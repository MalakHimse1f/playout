// Each feature ships to its own devices, chosen from the project's: a web-only billing feature in an app that
// ships to iPhone and the web, from its brief to its work orders, beside a feature that keeps both.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { renderOrder } from '../../src/core/render.js';
import { checkStage } from '../../src/core/validate.js';
import { featureBuildSummary, featureTargetIds } from '../../src/core/targets.js';
import { createFeature, runPipeline } from '../../src/server/pipeline.js';
import { askPromptHook } from '../../src/server/capabilities.js';
import { buildPrompt } from '../../src/server/prompt.js';
import { actor, openContext, update } from '../../src/server/stage.js';
import { billingAgent, billingBrief, billingOutputs, saasFiles } from './billing.js';
import { fakeSheets, tempDir, useHome, write } from './helpers.js';
import { checkLayout } from '../../src/server/layout-studio.js';
import { findBrowser } from '../../src/server/raster.js';

// The check's words live in the web app, which imports core and the device kits by their served paths.
const served = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
register(`data:text/javascript,${encodeURIComponent(`export const resolve = (spec, context, next) => { const map = ${JSON.stringify(served)}; const at = Object.keys(map).find((k) => spec.startsWith(k)); return next(at ? map[at] + spec.slice(at.length) : spec, context); };`)}`);
const { checkedDevices, howText, issueText, measuredText, undrawnText } = await import('../../src/web/js/layout/check-words.js');
let noBrowser = false;
try { findBrowser(); } catch (error) { noBrowser = error.message; }

const block = (prompt, title) => {
  const at = prompt.indexOf(`## ${title}\n`);
  if (at === -1) return null;
  const rest = prompt.slice(at + title.length + 4);
  const end = rest.indexOf('\n## ');
  return end === -1 ? rest : rest.slice(0, end);
};

async function saas(t, agentOver) {
  useHome(t);
  const dir = tempDir(t);
  write(dir, saasFiles());
  const agent = billingAgent(agentOver);
  const deps = { runAgent: agent.runAgent, sheets: fakeSheets() };
  const open = (id) => openContext(dir, id, { deps });
  return { dir, agent, deps, open };
}

test('a web-only billing feature: every stage, estimate, spec and work order uses the web alone', async (t) => {
  const { dir, agent, deps, open } = await saas(t);
  const record = await createFeature(dir, { brief: billingBrief, targets: ['web'], who: { by: 'Pat', seat: 'product' }, deps });
  assert.deepEqual(record.targets, ['web']);
  const log = fs.readFileSync(path.join(dir, '.playout', 'features', record.id, 'log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(log.map((l) => l.op), ['new', 'set-targets']);
  assert.deepEqual(log[1].args, { targets: ['web'], added: [], removed: ['iphone'] });

  const ctx = open(record.id);
  assert.equal((await runPipeline(ctx, { to: 'facts' })).stopped, null);
  for (const fact of ctx.record.stage.facts.facts) update(ctx, (r) => R.confirmFact(r, fact.id, fact.proposed, actor('Pat', 'product')));
  assert.equal((await runPipeline(ctx, { from: 'decisions', to: 'decisions' })).stopped, null);
  for (const d of ctx.record.stage.decisions.decisions) update(ctx, (r) => R.choose(r, d.id, d.proposed, actor('Pat', 'product')));
  assert.equal((await runPipeline(ctx, { from: 'layout' })).stopped, null);
  assert.deepEqual(agent.calls.map((c) => c.stage), ['ground', 'research', 'facts', 'decisions', 'layout', 'plan']);

  // Every agent hears once that this feature ships to the web and leaves the iPhone out.
  for (const { stage, prompt } of agent.calls) {
    const devices = block(prompt, 'Devices this feature ships to');
    assert.ok(devices, `${stage} is told which devices this feature ships to`);
    assert.match(devices, /^Web browser\. A person chose these/);
    assert.match(devices, /also ships to iPhone 17, but this feature does not/);
  }
  const told = (stage) => agent.calls.find((c) => c.stage === stage).prompt;
  assert.deepEqual(JSON.parse(block(told('ground'), 'Existing screen pose keys (copy the full key)')), ['web/laptop']);
  assert.deepEqual(JSON.parse(block(told('facts'), 'targets')).map((x) => x.id), ['web']);
  assert.match(block(told('decisions'), 'primary (draw in this target and state)'), /"target":"web","state":"laptop"/);
  assert.deepEqual(JSON.parse(block(told('layout'), 'states')).map((s) => `${s.target}/${s.state}`), ['web/laptop']);
  assert.deepEqual(JSON.parse(block(told('plan'), 'layout')).states, ['web/laptop']);
  const orders = ctx.record.stage.plan.orders.map((o) => o.id);
  const build = (await buildPrompt('build', { project: ctx.project, record: ctx.record, extra: { orders } })).prompt;
  assert.match(block(build, 'Devices this feature ships to'), /Web browser/);
  assert.doesNotMatch(block(build, 'wireframes'), /iphone/);

  // The estimate counts one build, the web's; the same feature on both devices counts two.
  const settings = ctx.project.settings;
  const both = { ...ctx.record, targets: ['iphone', 'web'] };
  assert.equal(featureBuildSummary(ctx.record, settings, R.effects).builds, 1);
  assert.equal(featureBuildSummary(both, settings, R.effects).builds, 2);

  // The spec, its brief and each work order name the web and say the iPhone is not a target of this feature.
  const out = (name) => fs.readFileSync(path.join(dir, '.playout', 'features', record.id, 'out', name), 'utf8');
  const spec = out('spec.md');
  assert.match(spec, /Web browser/);
  assert.match(spec, /iPhone 17.*not a target of this feature/);
  assert.doesNotMatch(spec, /iphone\/portrait/);
  for (const id of orders) {
    const order = out(`orders/${id}.md`);
    assert.match(order, /web\/laptop/);
    assert.doesNotMatch(order, /iphone/i);
  }
});

test('a feature made without a choice keeps every project device, and another feature keeps its own', async (t) => {
  const { dir, deps, open } = await saas(t);
  const billing = await createFeature(dir, { brief: billingBrief, targets: ['web'], deps });
  const inbox = await createFeature(dir, { brief: '# Inbox\n\nSee new invoices as they arrive.', deps });
  assert.equal(inbox.targets, undefined, 'no choice is written when none was made');
  const settings = open(inbox.id).project.settings;
  assert.deepEqual(featureTargetIds(inbox, settings, R.effects), ['iphone', 'web']);
  assert.deepEqual(featureTargetIds(billing, settings, R.effects), ['web']);
  // Nothing is said about devices to the agents of a feature that leaves none out.
  const prompt = (await buildPrompt('research', { project: open(inbox.id).project, record: R.applyStage(inbox, 'ground', billingOutputs.ground).record })).prompt;
  assert.equal(block(prompt, 'Devices this feature ships to'), null);
});

test('a new feature cannot ship to a device the app does not', async (t) => {
  const { dir, deps } = await saas(t);
  await assert.rejects(createFeature(dir, { brief: billingBrief, targets: ['ipad'], deps }), /not a target this app ships to/);
  await assert.rejects(createFeature(dir, { brief: billingBrief, targets: [], deps }), /at least one target/);
  // Anyone who may start a feature may choose its devices, as it starts.
  const made = await createFeature(dir, { brief: billingBrief, targets: ['web'], who: { by: 'Lena', seat: 'lead' }, deps });
  assert.deepEqual(made.targets, ['web']);
});

test('an Ask on the web-only feature asks about the web alone, and an answer for the iPhone is sent back', async (t) => {
  const { dir, deps, open } = await saas(t);
  const record = await createFeature(dir, { brief: billingBrief, targets: ['web'], deps });
  const ctx = open(record.id);
  await runPipeline(ctx, { to: 'facts' });
  const asked = (await buildPrompt('ask', { project: ctx.project, record: ctx.record, extra: { question: 'Can we email a receipt?' } })).prompt;
  assert.deepEqual(JSON.parse(block(asked, 'targets')).map((x) => x.id), ['web']);
  const proposal = askPromptHook({ project: ctx.project, record: ctx.record, block: (title, value) => value });
  assert.deepEqual(JSON.parse(proposal).targets.map((x) => x.id), ['web']);
  const answer = billingOutputs.ask;
  const check = (value) => checkStage('ask', value, { record: ctx.record, project: ctx.project.settings });
  assert.deepEqual(check(answer), []);
  const both = { ...answer, per_target: [{ ...answer.per_target[0], target: 'iphone' }, answer.per_target[0]] };
  assert.match(check(both).map((p) => p.msg).join(), /in this order: web/);
});

test('a device left out after the layout was drawn is left out of the work orders and what agents are told', async (t) => {
  const { dir, deps, open } = await saas(t);
  const record = await createFeature(dir, { brief: billingBrief, deps });
  const ctx = open(record.id);
  await runPipeline(ctx, { to: 'facts' });
  for (const fact of ctx.record.stage.facts.facts) update(ctx, (r) => R.confirmFact(r, fact.id, fact.proposed, actor('Pat', 'product')));
  // The canned platforms answer keeps the web; this feature was set to both before anything was drawn.
  update(ctx, (r) => R.setTargets(r, ['iphone', 'web'], actor('Pat', 'product'), ctx.project.settings));
  await runPipeline(ctx, { from: 'decisions', to: 'decisions' });
  for (const d of ctx.record.stage.decisions.decisions) update(ctx, (r) => R.choose(r, d.id, d.proposed, actor('Pat', 'product')));
  // A layout drawn for both devices; the iPhone pose of the plan screen is drawn the same as the web's.
  const twoDevices = structuredClone(billingOutputs.layout);
  twoDevices.screens[0].states.unshift({ target: 'iphone', state: 'portrait', screen: twoDevices.screens[0].states[0].screen });
  twoDevices.screens[1].states = [{ target: 'iphone', state: 'portrait', screen: twoDevices.screens[1].states[0].screen }, { target: 'web', state: 'laptop', same_as: 'iphone/portrait' }];
  update(ctx, (r) => R.applyStage(r, 'layout', twoDevices));
  update(ctx, (r) => R.setTargets(r, ['web'], actor('Pat', 'product'), ctx.project.settings));

  const shipped = R.shippedLayout(ctx.record, ctx.project.settings);
  assert.deepEqual(shipped.screens.map((s) => s.states.map((p) => `${p.target}/${p.state}`)), [['web/laptop'], ['web/laptop']]);
  // A pose drawn the same as a left-out one takes that drawing as its own.
  assert.ok(shipped.screens[1].states[0].screen);
  assert.equal(shipped.screens[1].states[0].same_as, undefined);
  // The drawings stay in the record: switching the iPhone back brings them back.
  assert.equal(ctx.record.stage.layout.screens[0].states.length, 2);

  const plan = (await buildPrompt('plan', { project: ctx.project, record: ctx.record })).prompt;
  assert.deepEqual(JSON.parse(block(plan, 'layout')).states, ['web/laptop']);
  await runPipeline(ctx, { from: 'plan' });
  const orders = ctx.record.stage.plan.orders.map((o) => o.id);
  for (const id of orders) assert.doesNotMatch(renderOrder(ctx.record, ctx.project.settings, id), /iphone/i);
  const build = (await buildPrompt('build', { project: ctx.project, record: ctx.record, extra: { orders } })).prompt;
  assert.doesNotMatch(block(build, 'wireframes'), /iphone/);
});

test('the layout check of a web-only feature measures the web at the size the project draws it, and says so', { skip: noBrowser, timeout: 60000 }, async (t) => {
  const { dir, deps, open } = await saas(t);
  const record = await createFeature(dir, { brief: billingBrief, targets: ['web'], deps });
  const ctx = open(record.id);
  await runPipeline(ctx, { to: 'facts' });
  for (const fact of ctx.record.stage.facts.facts) update(ctx, (r) => R.confirmFact(r, fact.id, fact.proposed, actor('Pat', 'product')));
  await runPipeline(ctx, { from: 'decisions', to: 'decisions' });
  for (const d of ctx.record.stage.decisions.decisions) update(ctx, (r) => R.choose(r, d.id, d.proposed, actor('Pat', 'product')));
  await runPipeline(ctx, { from: 'layout', to: 'layout' });
  // The web kit knows four sizes and the app ships to the iPhone too; the project draws the web at laptop size only.
  const report = await checkLayout(ctx.record, ctx.project);
  assert.equal(report.error, undefined);
  assert.equal(report.states, 1);
  assert.deepEqual(report.sizes, ['web/laptop']);
  assert.deepEqual(report.devices, [{ target: 'web', name: 'Web browser', unit: 'px', tap: 24 }]);
  const how = howText(checkedDevices(report));
  assert.match(how, /anything you click is big enough to hit \(24 × 24 px in a web browser\)/);
  assert.doesNotMatch(how, /iPhone|44|finger/);
  // Before the check has run on both devices, its words name each at its own size.
  const columns = [{ target: 'iphone', state: 'portrait', device: 'iPhone 17' }, { target: 'web', state: 'laptop', device: 'Web browser' }];
  assert.match(howText(checkedDevices(null, columns)), /tap or click is big enough to hit \(44 × 44 pt on iPhone 17 and 24 × 24 px in a web browser\)/);
});

test('Device added after drawing: the layout check says the drawing is stale and passes nothing for the new device', { skip: noBrowser, timeout: 60000 }, async (t) => {
  const { dir, deps, open } = await saas(t);
  const record = await createFeature(dir, { brief: billingBrief, targets: ['web'], deps });
  const ctx = open(record.id);
  await runPipeline(ctx, { to: 'facts' });
  for (const fact of ctx.record.stage.facts.facts) update(ctx, (r) => R.confirmFact(r, fact.id, fact.proposed, actor('Pat', 'product')));
  await runPipeline(ctx, { from: 'decisions', to: 'decisions' });
  for (const d of ctx.record.stage.decisions.decisions) update(ctx, (r) => R.choose(r, d.id, d.proposed, actor('Pat', 'product')));
  await runPipeline(ctx, { from: 'layout', to: 'layout' });
  // Given the iPhone was added after Layout was drawn for the web
  const added = R.setTargets(ctx.record, ['iphone', 'web'], actor('Pat', 'product'), ctx.project.settings).record;
  assert.match(R.readyCheck(added, ctx.project.settings).find((l) => l.id === 'layout').detail, /is not drawn for iPhone/);
  // When the check runs before a redraw
  const report = await checkLayout(added, ctx.project);
  // Then the iPhone is not measured from the web's drawing, and the result says why instead of "Everything fits"
  assert.equal(report.error, undefined);
  assert.deepEqual(report.sizes, ['web/laptop']);
  assert.deepEqual(report.undrawn, ['iphone/portrait']);
  assert.ok(report.devices.every((d) => d.target !== 'iphone'));
  const words = undrawnText(report.undrawn, (key) => (key === 'iphone/portrait' ? 'iPhone 17 (portrait)' : key), report.issues.length);
  assert.equal(words.title, report.issues.length ? null : 'Not checked on iPhone 17 (portrait)');
  assert.match(words.body, /^The drawing is behind the choices\. It is not drawn for iPhone 17 \(portrait\), so the check left it out.* Lay it out again to check it\.$/);
  // A drawing that covers every device it ships to has nothing to say here.
  assert.equal(undrawnText([], String), null);
});

test('a tap issue on the web is about clicking with a pointer, and on the iPhone about a finger', () => {
  const layout = { parts: [{ id: 'plan-picker', name: 'Plan picker' }], screens: [{ id: 'plan', name: 'Plan' }] };
  const web = issueText(layout, { kind: 'tap', part: 'plan-picker', screen: 'plan', target: 'web', tap: 24, unit: 'px', detail: '20 × 18 px, needs 24 × 24 px' });
  assert.deepEqual(web, { title: 'Plan picker is too small to click', body: 'It measures 20 × 18 px. A pointer needs 24 × 24 px. On Plan.' });
  const phone = issueText(layout, { kind: 'tap', part: 'plan-picker', screen: 'plan', target: 'iphone', tap: 44, unit: 'pt', detail: '40 × 30 pt, needs 44 × 44 pt' });
  assert.equal(phone.title, 'Plan picker is too small to tap');
  assert.match(phone.body, /A finger needs 44 × 44 pt/);
  // Before the check has run, its words follow the devices the feature ships.
  assert.match(howText(checkedDevices(null, [{ target: 'web', state: 'laptop', device: 'Web browser' }])), /\(24 × 24 px in a web browser\)/);
  assert.equal(measuredText(['web/laptop'], () => 'Web browser (1366 px)'), 'Measured on Web browser (1366 px).');
});
