import assert from 'node:assert/strict';
import { test } from 'node:test';

import { renderOrder, renderSpec } from '../../src/core/render.js';
import { layoutRequestsPackage, registerLayoutRequests, unregisterLayoutRequests } from '../../src/server/layout-requests.js';
import { readRecord } from '../../src/server/store.js';
import { call, finished, world } from './helpers.test.js';

const post = (server, url, body) => call(server, 'POST', url, { body });
const section = (prompt, title) => JSON.parse(new RegExp(`^## ${title}\\n(.*)$`, 'm').exec(prompt)[1]);
const measured = async () => [{ states: 2, issues: [], notes: [] }]; // no Chrome in tests

/** A fake agent for the redraw stage: renames what it is asked to in quotes, puts motion in the spec. */
function redraw(opts) {
  const comments = section(opts.prompt, 'comments');
  const screens = section(opts.prompt, 'screens');
  const changed = [];
  const answers = comments.map((c) => {
    if (/bounce|slide/i.test(c.says)) return { request: c.id, outcome: 'spec', reply: "I can't show this in a drawing. I added it to the spec." };
    const screen = screens.find((s) => s.id === c.screen);
    screen.states[0].screen.nav.title = /"([^"]+)"/.exec(c.says)[1];
    changed.push(screen);
    return { request: c.id, outcome: 'drawn', reply: 'Renamed the title.' };
  });
  return { screens: changed, answers };
}

test('a comment sent to an agent redraws the screen in place; one it cannot draw becomes a note for the order that builds it', async (t) => {
  registerLayoutRequests();
  t.after(() => unregisterLayoutRequests());
  const { server, base, dir, f } = await world(t, { ready: true, script: { redraw }, deps: { packages: [layoutRequestsPackage], layoutMeasure: measured } });
  const pin = { x: 0.5, y: 0.1, label: 'Name', target: 'iphone', state: 'portrait', part: 'habit-name' };

  const sent = await post(server, `${base}/redraw`, { text: 'Call this screen "Add a habit"', on: { kind: 'screen', ref: 'habit-form' }, pin });
  assert.equal(sent.status, 200, sent.text);
  assert.deepEqual(sent.json.requests, ['r1']);
  assert.equal(sent.json.record.requests[0].state, 'waiting');
  const job = await finished(server, sent.json.job.id);
  assert.equal(job.state, 'done', JSON.stringify(job.error ?? job));

  let record = readRecord(dir, f);
  assert.equal(record.requests[0].state, 'drawn');
  assert.equal(record.requests[0].reply, 'Renamed the title.');
  assert.equal(record.stage.layout.screens.find((s) => s.id === 'habit-form').states[0].screen.nav.title, 'Add a habit');
  assert.equal(record.stage.layout.studio.check.states, 2, 'the new drawing is measured again');

  const motion = await post(server, `${base}/redraw`, { text: 'Slide the history list in from the right', on: { kind: 'screen', ref: 'history' } });
  assert.equal(motion.status, 200, motion.text);
  await finished(server, motion.json.job.id);
  record = readRecord(dir, f);
  assert.equal(record.requests[1].state, 'noted');
  assert.match(record.requests[1].reply, /can't show this in a drawing/);
  assert.equal(record.notes[0].text, 'Slide the history list in from the right');

  // The note is in the spec and in the work order that builds the history screen, and no other.
  assert.match(renderSpec(record), /## Notes[\s\S]*Slide the history list in from the right/);
  assert.match(renderOrder(record, {}, 'history'), /Notes for what you build[\s\S]*Slide the history list/);
  assert.doesNotMatch(renderOrder(record, {}, 'form'), /Slide the history list/);

  // A drawn request can be cleared; the change stays.
  const cleared = await post(server, `${base}/op`, { op: 'dropRequest', args: ['r1'] });
  assert.equal(cleared.status, 200, cleared.text);
  assert.equal(cleared.json.record.requests.length, 1);
  assert.equal(cleared.json.record.stage.layout.screens.find((s) => s.id === 'habit-form').states[0].screen.nav.title, 'Add a habit');
});

test('add to the spec needs no agent; empty words and unknown screens are refused plainly', async (t) => {
  const { server, base } = await world(t, { ready: true, deps: { packages: [layoutRequestsPackage], layoutMeasure: measured } });
  const added = await post(server, `${base}/op`, { op: 'addNote', args: [{ on: { kind: 'screen', ref: 'history' }, text: 'Haptic tick on each row' }] });
  assert.equal(added.status, 200, added.text);
  assert.equal(added.json.record.notes[0].text, 'Haptic tick on each row');
  const empty = await post(server, `${base}/redraw`, { text: '  ', on: { kind: 'screen', ref: 'history' } });
  assert.equal(empty.status, 409);
  assert.match(empty.json.error, /cannot be empty/);
  const unknown = await post(server, `${base}/redraw`, { text: 'Bigger', on: { kind: 'screen', ref: 'nope' } });
  assert.equal(unknown.status, 409);
  const nothing = await post(server, `${base}/redraw`, {});
  assert.equal(nothing.status, 409);
  assert.match(nothing.json.error, /Nothing is waiting/);
});

test('measured issues go to the agent in plain words, once each', async (t) => {
  const asked = [];
  const answer = (opts) => {
    const comments = section(opts.prompt, 'comments');
    asked.push(...comments);
    return { answers: comments.map((c) => ({ request: c.id, outcome: 'drawn', reply: 'Made it bigger.' })) };
  };
  const issue = { key: 'habit-name/tap', kind: 'tap', part: 'habit-name', screen: 'habit-form', screens: ['habit-form'], target: 'iphone', state: 'portrait', detail: '30 × 30 pt tap target, needs 44 × 44 pt', amount: 14, affected: ['iphone/portrait'] };
  const issues = async () => [{ states: 1, issues: [issue], notes: [] }];
  const { server, base, dir, f } = await world(t, { ready: true, script: { redraw: answer }, deps: { packages: [layoutRequestsPackage], layoutMeasure: issues } });
  const measure = await post(server, `${base}/op`, { op: 'layoutStudio', args: [{ kind: 'check' }] });
  assert.equal(measure.status, 200, measure.text);
  assert.equal(readRecord(dir, f).stage.layout.studio.check.issues.length, 1);

  const sent = await post(server, `${base}/redraw`, { issues: ['habit-name/tap'] });
  assert.equal(sent.status, 200, sent.text);
  await finished(server, sent.json.job.id);
  assert.equal(asked.length, 1);
  assert.match(asked[0].says, /smaller than the 44 pt a finger needs/);
  assert.equal(readRecord(dir, f).requests[0].issue, 'habit-name/tap');
  const gone = await post(server, `${base}/redraw`, { issues: ['not-measured'] });
  assert.equal(gone.status, 409);
});

test('the redraw agent draws from the component library: "make this a bottom sheet" gets the kit\'s sheet, and the spec names it', async (t) => {
  registerLayoutRequests();
  t.after(() => unregisterLayoutRequests());
  let seen = null;
  const sheet = (opts) => {
    seen = opts.prompt;
    const [comment] = section(opts.prompt, 'comments');
    const screen = section(opts.prompt, 'screens').find((s) => s.id === comment.screen);
    return { screens: [{ ...screen, library: ['bottom-sheet'] }], answers: [{ request: comment.id, outcome: 'drawn', reply: 'It opens as a bottom sheet now.' }] };
  };
  const { server, base, f, dir } = await world(t, { ready: true, script: { redraw: sheet }, deps: { packages: [layoutRequestsPackage], layoutMeasure: measured } });
  const sent = await post(server, `${base}/redraw`, { text: 'Make this a bottom sheet', on: { kind: 'screen', ref: 'habit-form' } });
  assert.equal(sent.status, 200, sent.text);
  assert.equal((await finished(server, sent.json.job.id)).state, 'done');

  const library = section(seen, 'component library');
  assert.equal(library.find((c) => c.id === 'bottom-sheet').name, '.sheet', 'the agent is told the component by its SwiftUI name');
  assert.ok(Array.isArray(section(seen, 'catalog')), 'and the app\'s own components');
  const record = readRecord(dir, f);
  assert.deepEqual(record.stage.layout.screens.find((s) => s.id === 'habit-form').library, ['bottom-sheet']);
  const screenName = record.stage.layout.screens.find((s) => s.id === 'habit-form').name;
  const spec = renderSpec(record);
  assert.ok(spec.includes(`${screenName}: Bottom sheet (.sheet)`), `the spec names the component under the kit rules:
${spec.slice(-1500)}`);
});
