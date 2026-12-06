// PL-184: the concepts canvas asks for a change to one concept. The job names the elements it marks while it runs;
// Undo puts the revision before back; a failed change says it did not apply.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { conceptsHttpPackage } from '../../src/server/concepts.js';
import { readRecord, saveRecord } from '../../src/server/store.js';
import { call, finished, world } from './helpers.test.js';

const post = (server, url, body = {}) => call(server, 'POST', url, { body });
const tokens = JSON.parse(readFileSync(new URL('../core/fixtures/visual-directions.json', import.meta.url))).options[0].tokens;
const screens = [{ id: 'ledger', title: 'Ledger' }];
const concept = (name, wedge) => ({ name, pitch: `${name}.`, wedge, direction: { name: `${name} look`, tokens }, screens });
const drawn = { screens: [{ id: 'ledger', html: '<h1 data-el="title">Runway</h1><p data-el="balance-today" style="font-size:16px">$1,240</p>' }], spec: '## Ledger\n\n### title\nThe name.\n\n### balance-today\nEnding balance.' };
const bigger = { screens: [{ id: 'ledger', html: drawn.screens[0].html.replace('16px', '40px') }], spec: '## Ledger\n\n### title\nThe name.\n\n### balance-today\nEnding balance, now 40px.' };

async function threeConcepts(t, change) {
  const script = {
    scout: { markdown: '## Competitors\n\nYNAB.', sources: [], questions: [] },
    concepts: { assumptions: [], concepts: [concept('Runway', 'Paycheck runway'), concept('Daybook', 'A daily money journal'), concept('What-if', 'Try a purchase before making it')] },
    draw: (opts) => (/^## change$/m.test(opts.prompt) ? change : drawn),
  };
  const { server, p, dir } = await world(t, { over: { repo: null, kit: null }, script, deps: { packages: [conceptsHttpPackage] } });
  const made = await post(server, `/api/projects/${p}/features`, { brief: 'A personal finance app', size: 'concept', concept: { depth: 'shallow', market: false, primary: 'iphone/portrait' } });
  const base = `/api/projects/${p}/features/${made.json.record.id}`;
  const job = await finished(server, (await post(server, `${base}/autopilot`)).json.job.id);
  assert.equal(job.state, 'done', job.error);
  const revisions = async () => (await call(server, 'GET', `${base}/concepts`)).json.concepts.map((c) => c.revision);
  return { server, base, revisions, dir, f: made.json.record.id };
}

test('Ask changes concept 1: the job marks balance-today, the screen and spec land, the others keep their revision, Undo restores', async (t) => {
  const { server, base, revisions } = await threeConcepts(t, bigger);
  assert.deepEqual(await revisions(), [1, 1, 1]);
  const started = await post(server, `${base}/concepts/1/change`, { change: 'make today\'s balance bigger' });
  assert.equal(started.status, 200, started.text);
  assert.deepEqual([started.json.job.kind, started.json.job.request.n, started.json.job.request.els], ['change', 1, ['balance-today']], 'the canvas knows what to mark from the start');
  const job = await finished(server, started.json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.deepEqual(await revisions(), [2, 1, 1]);
  assert.match((await call(server, 'GET', `${base}/concepts/1/screens/ledger`)).text, /font-size:40px/);
  assert.match((await call(server, 'GET', `${base}/concepts/1/screens/ledger`)).text, /playout==='work'.*data-po-work/, 'the picker marks what a change works on');
  assert.match((await call(server, 'GET', `${base}/concepts`)).json.concepts[0].spec, /now 40px/);

  const undo = await post(server, `${base}/concepts/1/undo`, { job: started.json.job.id });
  assert.equal(undo.status, 200, undo.text);
  assert.deepEqual(await revisions(), [1, 1, 1]);
  assert.match((await call(server, 'GET', `${base}/concepts/1/screens/ledger`)).text, /font-size:16px/);
  assert.equal((await post(server, `${base}/concepts/1/undo`, { job: started.json.job.id })).status, 409);
});

test('PL-202: each concept says which change its Undo puts back, until the next change; an Undo of an older change is refused', async (t) => {
  const { server, base, revisions } = await threeConcepts(t, bigger);
  const change = async (words) => {
    const started = await post(server, `${base}/concepts/1/change`, { change: words });
    assert.equal((await finished(server, started.json.job.id)).state, 'done');
    return started.json.job.id;
  };
  const undoOf = async () => (await call(server, 'GET', `${base}/concepts`)).json.concepts.map((c) => c.undo);
  assert.deepEqual(await undoOf(), [null, null, null], 'nothing to undo before a change');
  const first = await change('make today\'s balance bigger');
  const [one, two] = await undoOf();
  assert.deepEqual([one.job, one.change, typeof one.at, two], [first, 'make today\'s balance bigger', 'string', null]);

  const second = await change('make the title bigger');
  assert.equal((await undoOf())[0].job, second, 'the next change replaces what Undo puts back');
  for (const body of [{ job: first }, {}]) {
    const refused = await post(server, `${base}/concepts/1/undo`, body);
    assert.equal(refused.status, 409, JSON.stringify(body));
    assert.match(refused.json.error, /Runway has changed since, so that change cannot be undone/);
  }
  assert.deepEqual(await revisions(), [3, 1, 1], 'a refused Undo changes nothing');
  assert.equal((await post(server, `${base}/concepts/1/undo`, { job: 7 })).status, 400);

  assert.equal((await post(server, `${base}/concepts/1/undo`, { job: second })).status, 200);
  assert.deepEqual(await revisions(), [2, 1, 1]);
  assert.deepEqual(await undoOf(), [null, null, null], 'one step back: the change before has no Undo of its own');
  assert.equal((await post(server, `${base}/concepts/1/undo`, { job: first })).status, 409);
});

test('a failed change leaves the concept as it was and says the change did not apply', async (t) => {
  const { server, base, revisions } = await threeConcepts(t, { screens: [], spec: 'nothing' });
  const started = await post(server, `${base}/concepts/2/change`, { change: 'add a weekly view', el: 'title' });
  assert.deepEqual(started.json.job.request.els, ['title']);
  const job = await finished(server, started.json.job.id);
  assert.equal(job.state, 'failed');
  assert.match(job.error, /The change did not apply: .*Daybook is as it was\./);
  assert.deepEqual(await revisions(), [1, 1, 1]);
  assert.match((await call(server, 'GET', `${base}/concepts/2/screens/ledger`)).text, /font-size:16px/);
  assert.equal((await post(server, `${base}/concepts/9/change`, { change: 'x' })).status, 404);
  assert.equal((await post(server, `${base}/concepts/1/change`, {})).status, 400);
});

test('a handed-off slice refuses Undo the same way it refuses a change', async (t) => {
  const { server, base, dir, f, revisions } = await threeConcepts(t, bigger);
  assert.equal((await finished(server, (await post(server, `${base}/concepts/1/change`, { change: 'bigger balance today' })).json.job.id)).state, 'done');
  saveRecord(dir, { ...readRecord(dir, f), handoff: { by: 'Lane', at: '2026-12-05T10:00:00Z', version: 'v1', accepted: null, snapshot: { v: 1 } } });
  for (const what of ['change', 'undo']) {
    const refused = await post(server, `${base}/concepts/1/${what}`, { change: 'x' });
    assert.equal(refused.status, 409, what);
    assert.match(refused.json.error, /handed off/);
  }
  assert.deepEqual(await revisions(), [2, 1, 1]);
});
