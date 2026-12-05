import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import * as E from '../../src/core/engineering-refs.js';
import * as R from '../../src/core/record.js';
import { buildPrompt, registerPromptHook, unregisterPromptHook } from '../../src/server/prompt.js';
import {
  buildEngineeringPromptHook, engineeringHttpPackage, researchEngineeringPromptHook,
} from '../../src/server/engineering-refs.js';
import { VISITOR_ADDRESS, call, join, world } from './helpers.test.js';

const post = (server, url, body, opts = {}) => call(server, 'POST', url, { body, ...opts });
const remote = VISITOR_ADDRESS;

test('engineering HTTP package enforces owner vs visitor seats, template IDs, ops, ready check, and build stops', async (t) => {
  E.registerEngineeringRefsCore();
  t.after(() => E.unregisterEngineeringRefsCore());

  const { server, p, base, dir } = await world(t, {
    share: true,
    ready: true,
    deps: { packages: [engineeringHttpPackage] },
  });

  // Register a team ADR template inside .playout/templates/adr.md and wire it in playout.json.
  const tplDir = path.join(dir, '.playout', 'templates');
  fs.mkdirSync(tplDir, { recursive: true });
  fs.writeFileSync(path.join(tplDir, 'adr.md'), '# Team ADR: {{title}}\n\n## Context\n{{question}}\n\n## Engineering decision\n\n');
  const settingsPath = path.join(dir, '.playout', 'playout.json');
  const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
  settings.playbook.engineeringTemplates = [{ id: 'team-adr', name: 'Team ADR', file: 'templates/adr.md' }];
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));

  const prodCookie = await join(server, { name: 'Pat', seat: 'product' });
  const engCookie = await join(server, { name: 'Morgan', seat: 'engineering' });

  // 1. Owner reads registered engineering templates by ID; invalid path/traversal rejected with 400; unknown ID 404.
  const tplList = await call(server, 'GET', `/api/projects/${p}/engineering/templates`);
  assert.equal(tplList.status, 200);
  assert.ok(tplList.json.templates.some((x) => x.id === 'team-adr'));

  const tplRead = await call(server, 'GET', `/api/projects/${p}/engineering/templates/team-adr`);
  assert.equal(tplRead.status, 200);
  assert.match(tplRead.json.text, /# Team ADR: \{\{title\}\}/);

  const tplMissing = await call(server, 'GET', `/api/projects/${p}/engineering/templates/nonexistent`);
  assert.equal(tplMissing.status, 404);

  const tplBad = await call(server, 'GET', `/api/projects/${p}/engineering/templates/..%2Fplayout.json`);
  assert.equal(tplBad.status, 400);

  // Visitor is denied template.read with 403.
  const tplVisitor = await call(server, 'GET', `/api/projects/${p}/engineering/templates/team-adr`, { remote, cookie: prodCookie });
  assert.equal(tplVisitor.status, 403);
  const tplEngVisitor = await call(server, 'GET', `/api/projects/${p}/engineering/templates/team-adr`, { remote, cookie: engCookie });
  assert.equal(tplEngVisitor.status, 403);

  // 2. Product visitor flags an engineering question on a chosen slice-1 option.
  const initial = (await call(server, 'GET', base)).json;
  const slice1Scenario = R.scenarios(initial.record, 1).find((s) => s.option);
  const decision = R.allDecisions(initial.record).find((d) => d.id === slice1Scenario.id);
  const chosenOpt = slice1Scenario.option;

  const flagged = await post(server, `${base}/op`, {
    op: 'flagEngineeringQuestion',
    args: [{
      title: 'Background refresh',
      question: 'Can this refresh without opening the app?',
      decisions: [decision.id],
      options: [`${decision.id}/${chosenOpt}`],
      owner: 'Morgan',
      priceRange: { lo: 2, hi: 4 },
    }],
    base: initial.revision,
    requestId: 'flag-bg-refresh-1',
  }, { remote, cookie: prodCookie });
  assert.equal(flagged.status, 200, flagged.text);
  assert.equal(flagged.json.record.engineeringRefs.length, 1);

  // Replay with same requestId returns idempotent response.
  const replay = await post(server, `${base}/op`, {
    op: 'flagEngineeringQuestion',
    args: [{
      title: 'Background refresh',
      question: 'Can this refresh without opening the app?',
      decisions: [decision.id],
      options: [`${decision.id}/${chosenOpt}`],
      owner: 'Morgan',
      priceRange: { lo: 2, hi: 4 },
    }],
    base: initial.revision,
    requestId: 'flag-bg-refresh-1',
  }, { remote, cookie: prodCookie });
  assert.equal(replay.status, 200);
  assert.equal(replay.json.replayed, true);

  // 3. Product visitor CANNOT assign or mark decided (409 Refused).
  const prodResolve = await post(server, `${base}/op`, {
    op: 'resolveEngineeringRef',
    args: ['eng-1', { owner: 'Morgan', link: 'docs/adr/0012.md', effects: [{ kind: 'none' }] }],
  }, { remote, cookie: prodCookie });
  assert.equal(prodResolve.status, 409);
  assert.match(prodResolve.json.error, /Only engineering/);

  // Hand-off is blocked while engineering ref is open on slice 1.
  const blockedHandoff = await post(server, `${base}/op`, { op: 'handOff', args: [] }, { remote, cookie: prodCookie });
  assert.equal(blockedHandoff.status, 409);
  assert.match(blockedHandoff.json.error, /Engineering decisions resolved/);

  // 4. Engineering visitor CAN resolve the ref with durable link and price correction.
  const resolved = await post(server, `${base}/op`, {
    op: 'resolveEngineeringRef',
    args: ['eng-1', {
      owner: 'Morgan',
      link: 'docs/adr/0012-background-refresh.md',
      effects: [{ kind: 'price', decision: decision.id, option: chosenOpt, n: 2, why: 'Reuse existing task.' }],
    }],
    base: flagged.json.revision,
    requestId: 'resolve-bg-refresh-1',
  }, { remote, cookie: engCookie });
  assert.equal(resolved.status, 200, resolved.text);
  assert.equal(resolved.json.record.engineeringRefs[0].status, 'decided');
  assert.equal(resolved.json.record.prices[`${decision.id}/${chosenOpt}`].n, 2);

  // 5. Export includes the engineering record link in spec, brief, backlog, and matching work order.
  const exported = await post(server, `${base}/export`, {});
  assert.equal(exported.status, 200, exported.text);
  const specFile = await call(server, 'GET', `/files/${p}/${initial.record.id}/out/spec.md`);
  assert.match(specFile.text, /docs\/adr\/0012-background-refresh\.md/);
  const backlogFile = await call(server, 'GET', `/files/${p}/${initial.record.id}/out/backlog.json`);
  assert.equal(backlogFile.json.engineering_refs[0].link, 'docs/adr/0012-background-refresh.md');

  // 6. Engineering build stop: owner raises stop, product visitor cannot resolve, engineering visitor resolves.
  const orderId = resolved.json.record.stage.plan.orders[0].id;
  const visitorStop = await post(server, `${base}/op`, {
    op: 'raiseEngineeringStop',
    args: [orderId, { question: 'Need schema guidance.' }],
  }, { remote, cookie: prodCookie });
  assert.equal(visitorStop.status, 403);

  const ownerStop = await post(server, `${base}/op`, {
    op: 'raiseEngineeringStop',
    args: [orderId, { refId: 'eng-1', question: 'Need background task quota guidance.' }],
  });
  assert.equal(ownerStop.status, 200, ownerStop.text);
  assert.equal(ownerStop.json.record.orders[orderId].kind, 'engineering');
  assert.equal(ownerStop.json.record.orders[orderId].owner, 'Morgan');

  const prodStopResolve = await post(server, `${base}/op`, {
    op: 'resolveEngineeringStop',
    args: [orderId, { resolution: 'Use default quota.' }],
  }, { remote, cookie: prodCookie });
  assert.equal(prodStopResolve.status, 409);

  const engStopResolve = await post(server, `${base}/op`, {
    op: 'resolveEngineeringStop',
    args: [orderId, { resolution: 'Use low-priority background queue.' }],
  }, { remote, cookie: engCookie });
  assert.equal(engStopResolve.status, 200, engStopResolve.text);
  assert.notEqual(engStopResolve.json.record.orders[orderId].state, 'question');
});

test('research and build prompt hooks import accepted profile records and applicable engineering links', async (t) => {
  registerPromptHook('research', 'engineering-refs', researchEngineeringPromptHook);
  registerPromptHook('build', 'engineering-refs', buildEngineeringPromptHook);
  t.after(() => {
    unregisterPromptHook('research', 'engineering-refs');
    unregisterPromptHook('build', 'engineering-refs');
  });

  const { dir, open } = await world(t, { ready: true });
  // Write a pinned project profile revision with accepted, proposed, and superseded engineering records.
  const revDir = path.join(dir, '.playout', 'profile', 'revisions', 'rev-test-1');
  fs.mkdirSync(revDir, { recursive: true });
  fs.writeFileSync(path.join(dir, '.playout', 'profile', 'current.json'), JSON.stringify({ digest: 'rev-test-1' }));
  fs.writeFileSync(path.join(revDir, 'records.json'), JSON.stringify([
    { id: 'adr-10', title: 'Local-first storage', status: 'accepted', link: 'docs/adr/0010-local.md', commit: '4f2c1a9', date: '2026-11-30', constraint: 'Store data locally first.' },
    { id: 'adr-11', title: 'Proposed cloud sync', status: 'proposed', link: 'docs/adr/0011-cloud.md', constraint: 'Ignore proposed.' },
    { id: 'adr-09', title: 'Old sync', status: 'superseded', supersededBy: 'adr-10', link: 'docs/adr/0009-old.md', constraint: 'Ignore superseded.' },
  ]));

  const ctx = open();
  const researchPrompt = await buildPrompt('research', { project: ctx.project, record: ctx.record });
  assert.match(researchPrompt.prompt, /docs\/adr\/0010-local\.md/);
  assert.match(researchPrompt.prompt, /4f2c1a9/);
  assert.doesNotMatch(researchPrompt.prompt, /0011-cloud\.md/);
  assert.doesNotMatch(researchPrompt.prompt, /0009-old\.md/);

  // Attach an engineering ref to the first order's scenario and verify build prompt cites it and stop rule.
  const firstOrder = ctx.record.stage.plan.orders.find((o) => o.scenario);
  const withRef = E.flagEngineeringQuestion(ctx.record, {
    title: 'Background refresh',
    question: 'Background cadence?',
    decisions: [firstOrder.scenario],
    owner: 'Morgan',
    link: 'docs/adr/0012-background-refresh.md',
  }, { by: 'Lane', seat: 'product', at: '2026-12-04T10:00:00Z' }).record;

  const buildPromptOut = await buildPrompt('build', {
    project: ctx.project,
    record: withRef,
    extra: { orders: [firstOrder.id] },
  });
  assert.match(buildPromptOut.prompt, /docs\/adr\/0012-background-refresh\.md/);
  assert.match(buildPromptOut.prompt, /Morgan/);
  assert.match(buildPromptOut.prompt, /list it in `engineering` with the record id as `ref`/);
});
