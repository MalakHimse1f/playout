import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { main } from '../../src/server/cli.js';
import { handoffHttpPackage } from '../../src/server/handoff.js';
import { featureDir, localFeatureDir, readRecord } from '../../src/server/store.js';
import { readUpdates, registerUpdateHook, registerUpdatesServer, takeUpdates, unregisterUpdateHook, unregisterUpdatesServer, updatesDir, updatesHttpPackage } from '../../src/server/updates.js';
import { VISITOR_ADDRESS, call, join, layout, world } from './helpers.test.js';

const packages = [handoffHttpPackage, updatesHttpPackage];
const post = (server, url, body, more = {}) => call(server, 'POST', url, { body, ...more });

test('Copy writes the files it points to first, and the text says where the item stands', async (t) => {
  const { server, base, dir, f } = await world(t, { ready: true, deps: { packages } });
  const out = path.join(dir, '.playout', 'features', f, 'out');
  fs.rmSync(out, { recursive: true, force: true }); // nobody exported
  const record = readRecord(dir, f);
  const id = R.planOrders(record)[1].id;

  const copied = await post(server, `${base}/handoff`, { order: id });
  assert.equal(copied.status, 200, copied.text);
  const file = path.join(out, 'orders', `${id}.md`);
  assert.ok(copied.json.text.includes(`- The work order: ${file}.`));
  const goal = R.planOrders(record)[1].goal;
  assert.ok(fs.readFileSync(file, 'utf8').includes(`## Goal

${goal}`), 'the file is the order as it is now');
  assert.ok(copied.json.text.includes(`order: ${id}\nspec: ${R.specVersion(record)}`));
  assert.match(copied.json.text, /## Where it stands\n\n- (Ready|Waiting)/);
  assert.match(copied.json.text, /update ".+" --order /);

  // A later change to the order is in the file the next copy points to.
  record.stage.plan.orders.find((o) => o.id === id).goal = 'A changed goal.';
  fs.writeFileSync(path.join(dir, '.playout', 'features', f, 'record.json'), JSON.stringify(record));
  await post(server, `${base}/handoff`, { order: id });
  assert.match(fs.readFileSync(file, 'utf8'), /A changed goal\./);

  const scenario = R.scenarios(record, 1)[0].id;
  const s = await post(server, `${base}/handoff`, { scenario });
  assert.equal(s.status, 200, s.text);
  assert.match(s.json.text, /^# Scenario: /);
  assert.equal((await post(server, `${base}/handoff`, { order: 'nothing' })).status, 404);
  assert.equal((await post(server, `${base}/handoff`, {})).status, 400);
});

test('a drawing that did not render is named missing in the exported order and the copied text, until an export draws it', async (t) => {
  // The history order goes from New habit (Before) to History (After). New habit fails to render.
  const flows = [{ from: 'habit-form', action: 'Save the habit', to: 'history', scenario: 'history' }];
  const { server, base, dir, f, sheets } = await world(t, { ready: true, script: { layout: { ...layout, flows } }, deps: { packages } });
  const out = path.join(dir, '.playout', 'features', f, 'out');
  const draw = sheets.renderWires;
  sheets.renderWires = async (shape, opts) => (await draw(shape, opts)).map((d) => {
    if (d.screen !== 'habit-form') return d;
    fs.rmSync(d.file);
    return { ...d, ok: false, error: 'the browser closed' };
  });
  fs.rmSync(path.join(out, '..', 'wires.key'), { force: true }); // what was drawn before no longer counts

  const copied = await post(server, `${base}/handoff`, { order: 'history' });
  assert.equal(copied.status, 200, copied.text);
  const order = fs.readFileSync(path.join(out, 'orders', 'history.md'), 'utf8');
  assert.match(order, /Before drawing missing for New habit, it did not render\. After History \(`\.\.\/wires\/history__iphone__portrait\.png`\)/);
  assert.ok(fs.existsSync(path.join(out, 'wires', 'history__iphone__portrait.png')), 'the drawing it links opens');
  assert.doesNotMatch(order, /habit-form__iphone__portrait\.png/);
  assert.match(copied.json.text, /The drawings it names: .+ \(some did not render, and the work order says which\)/);

  sheets.renderWires = draw;
  const again = await post(server, `${base}/handoff`, { order: 'history' });
  const fixed = fs.readFileSync(path.join(out, 'orders', 'history.md'), 'utf8');
  assert.match(fixed, /Before New habit \(`\.\.\/wires\/habit-form__iphone__portrait\.png`\)\. After History/);
  assert.ok(fs.existsSync(path.join(out, 'wires', 'habit-form__iphone__portrait.png')));
  assert.doesNotMatch(`${fixed}${again.json.text}`, /did not render/);
});

test('Copy after a Layout edit draws only the drawings the order needs and links no drawing older than the layout', async (t) => {
  // PL-009. The history order shows History; the form order shows New habit. Both screens change, as a Layout edit can.
  const { server, base, dir, f, sheets } = await world(t, { ready: true, deps: { packages } });
  const out = path.join(dir, '.playout', 'features', f, 'out');
  const file = path.join(dir, '.playout', 'features', f, 'record.json');
  const record = readRecord(dir, f);
  for (const screen of record.stage.layout.screens) screen.states[0].screen.nav = { title: `${screen.name}, edited` };
  fs.writeFileSync(file, JSON.stringify(record));
  const drew = () => sheets.calls.filter((c) => c.startsWith('renderWires'));
  const before = drew().length;

  const copied = await post(server, `${base}/handoff`, { order: 'history' });
  assert.equal(copied.status, 200, copied.text);
  assert.deepEqual(drew().slice(before), ['renderWires of history__iphone__portrait.png'], 'only the drawing the order needs');
  assert.match(fs.readFileSync(path.join(out, 'orders', 'history.md'), 'utf8'), /History: route `\/history`, in iphone\/portrait\n/, 'the order links its drawing');
  assert.doesNotMatch(copied.json.text, /did not render/);
  const form = fs.readFileSync(path.join(out, 'orders', 'form.md'), 'utf8');
  assert.match(form, /iphone\/portrait \(drawing out of date, copy this order or export to redraw it\)/, 'the other order does not link a drawing older than the layout');
  assert.doesNotMatch(form, /did not render/, 'a picture older than the layout did not fail to render');

  await post(server, `${base}/handoff`, { order: 'history' });
  assert.equal(drew().length, before + 1, 'a drawing that is current is not drawn again');
  const second = await post(server, `${base}/handoff`, { order: 'form' });
  assert.deepEqual(drew().slice(before + 1), ['renderWires of habit-form__iphone__portrait.png']);
  assert.doesNotMatch(`${second.json.text}${fs.readFileSync(path.join(out, 'orders', 'form.md'), 'utf8')}`, /did not render/);
  await post(server, `${base}/handoff`, { scenario: R.scenarios(record, 1)[0].id });
  assert.equal(drew().length, before + 2, 'a scenario links no drawing, so its copy draws none');
});

test('a visitor copies the order inside the text, with no path of this machine', async (t) => {
  const { server, base, dir, f } = await world(t, { ready: true, share: true, deps: { packages } });
  const cookie = await join(server);
  const id = R.planOrders(readRecord(dir, f))[0].id;
  const copied = await post(server, `${base}/handoff`, { order: id }, { remote: VISITOR_ADDRESS, cookie });
  assert.equal(copied.status, 200, copied.text);
  assert.match(copied.json.text, /## The work order\n\n---\nid: /);
  const home = process.env.USERPROFILE ?? process.env.HOME;
  for (const where of [dir, dir.replaceAll('\\', '/'), home, path.resolve('.')]) assert.ok(!copied.json.text.includes(where), `no ${where}`);
  assert.doesNotMatch(copied.json.text, /node "|key=/);
});

test('a hand-off in slice 2 neither points to nor sums up slice 1’s review, kept on disk as history (PL-258)', async (t) => {
  const { server, base, dir, f } = await world(t, { ready: true, deps: { packages } });
  const id = R.planOrders(readRecord(dir, f))[0].id;
  const file = path.join(localFeatureDir(dir, f), 'review.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ at: '2026-01-02T10:00:00Z', trigger: 'build', checks: [{ name: 'test', ok: true, ms: 900 }] }));
  const said = async () => (await post(server, `${base}/handoff`, { order: id })).json.text;

  // In the slice it was made in, it is the last review.
  const before = await said();
  assert.ok(before.includes(`- The last review: ${file}`), before);
  assert.match(before, /Last review of the feature, /);

  // The next round started after it: slice 2 has not been reviewed.
  const record = JSON.parse(fs.readFileSync(path.join(featureDir(dir, f), 'record.json'), 'utf8'));
  record.pastSlices = [{ n: 1, version: null, signoff: null, built: [], estimate: null, actual: null,
    started: { by: 'Lane', seat: 'product', at: '2026-06-01T10:00:00Z' }, archived: { handoff: null, plan: null, orders: {}, verdicts: null, verdictCalls: {} } }];
  fs.writeFileSync(path.join(featureDir(dir, f), 'record.json'), JSON.stringify(record));
  const after = await said();
  assert.ok(!after.includes('The last review:'), after);
  assert.doesNotMatch(after, /Last review of the feature/);
  assert.ok(fs.existsSync(file), 'slice 1’s review stays where it is');
});

test('an outside agent writes back with Playout not running; Playout takes it in by itself and a person undoes it', async (t) => {
  const { server, base, dir, f } = await world(t, { ready: true, deps: { packages } });
  const record = readRecord(dir, f);
  const order = R.planOrders(record)[0];
  const heard = [];
  registerUpdateHook('test', (event) => heard.push(event));
  t.after(() => unregisterUpdateHook('test'));

  // The command the copied text gives, run as an agent would, then a hand-written file that repeats it.
  registerUpdatesServer();
  t.after(() => unregisterUpdatesServer());
  const write = process.stdout.write;
  const printed = [];
  process.stdout.write = (chunk) => { printed.push(String(chunk)); return true; };
  let code;
  try {
    code = await main(['update', dir, '--order', order.id, '--spec', R.specVersion(record), '--status', 'done', '--did', 'Built the shell.', '--checks', 'npm test passed', '--by', 'Codex']);
  } finally {
    process.stdout.write = write;
  }
  assert.equal(code, 0, printed.join(''));
  fs.writeFileSync(path.join(updatesDir(dir), 'zz-again.md'), `order: ${order.id}\nspec: ${R.specVersion(record)}\nstatus: done\ndid: Built the shell.\nchecks: npm test passed\nby: Codex\n`);
  fs.writeFileSync(path.join(updatesDir(dir), 'zz-other.md'), 'order: not-here\nstatus: done\n');
  assert.equal(readUpdates(dir).length, 3);

  // Playout picks it up on its own (the watcher looks as soon as a file lands; here it is asked once).
  const taken = takeUpdates(dir, f);
  assert.equal(taken.taken.length, 2, 'the one for another feature is left alone');
  assert.equal(takeUpdates(dir, f), null, 'nothing is taken twice');
  let now = readRecord(dir, f);
  assert.equal(now.orders[order.id].state, 'done');
  const entries = Object.entries(now.updates);
  assert.deepEqual(entries.map(([, u]) => [u.applied, u.by]), [[true, 'Codex'], [false, 'Codex']]);
  assert.equal(entries[1][1].reason, 'The same update arrived before.');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(heard.map((e) => [e.featureId, e.update.status, e.update.order]), [[f, 'done', order.id]], 'the hook hears the outside "done"');
  const log = fs.readFileSync(path.join(dir, '.playout', 'features', f, 'log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).slice(-2);
  assert.deepEqual(log.map((l) => [l.op, l.seat, l.args.applied]), [['outside-update', 'agent', true], ['outside-update', 'agent', false]]);

  const copied = await post(server, `${base}/handoff`, { order: order.id });
  assert.match(copied.json.text, /- Built \(Codex reported it done from outside Playout on [\d-]+\), but not confirmed against the spec yet\./);

  const undo = await post(server, `${base}/op`, { op: 'undoUpdate', args: [entries[0][0]] });
  assert.equal(undo.status, 200, undo.text);
  now = readRecord(dir, f);
  assert.notEqual(now.orders[order.id].state, 'done');
  assert.equal(now.updates[entries[0][0]].undone.by.length > 0, true);
  assert.equal((await post(server, `${base}/op`, { op: 'undoUpdate', args: [entries[0][0]] })).status, 409);
});
