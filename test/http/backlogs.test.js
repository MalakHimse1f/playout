// PL-051: every registered project's backlog for the phone app and agents (docs/BACKLOG-API.md). Throwaway
// repositories in both formats (ShapeShiftr2's six statuses with declarations; Playout's Open-era statuses with an
// Area column and none), read and answered from "another device" with the access key, never a real project.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { backlogsHttpPackage } from '../../src/server/backlogs.js';
import { liveHttpPackage } from '../../src/server/live.js';
import { readBacklog, repositoryHttpPackage } from '../../src/server/repository.js';
import { addProject } from '../../src/server/store.js';
import { projectFiles, tempDir, useHome, write } from '../server/helpers.js';
import { VISITOR_ADDRESS, call, join, keyOf, listen, watching, world } from './helpers.test.js';

const packages = [liveHttpPackage, repositoryHttpPackage, backlogsHttpPackage];
const remote = VISITOR_ADDRESS;
const today = () => new Date().toLocaleDateString('sv');

const DECISION = (n, title, answer = '') => `# D-${n}: ${title}\n\nStatus: ${answer ? 'Decided' : 'Open'}\n\n## Question\n${title}?\n\n## Options\n- A: Weekly. One chart a week.\n- B: Monthly\n\nRecommendation: A. Coaches plan by week.\n\n## Answer\n${answer}`;

// ShapeShiftr2's format: the six statuses and custom answers, declared in "How this works".
const SHAPESHIFTR = {
  'BACKLOG.md': [
    '# Backlog', '', '## How this works', '',
    '- Status is one of Queued, In progress, Needs decision, Done, Installed, Deployed.',
    '- Done, Installed and Deployed are finished.',
    '- Custom answers: Choice Other with Own answer.',
    '', '| ID | Title | Type | Status |', '| --- | --- | --- | --- |',
    '| [SS-040](work/SS-040/) | Coach charts | Enhancement | Needs decision |',
    '| [SS-042](work/SS-042/) | Streak badge | Bug | Queued |',
    '| [SS-044](work/SS-044/) | Pick a tint | Enhancement | Needs decision |',
    '| [SS-039](work/SS-039/) | Old finished | Enhancement | Done |', '',
  ].join('\n'),
  'work/SS-040/item.md': '# SS-040: Coach charts\n\nEnhancement\n\n## Desired behavior\n\nCoaches see a chart of each client\'s week.\n\n```gherkin\nScenario: A chart\n```\n\n## Desired user experience and UI\n\nOne chart per card.\n\n## Definition of done\n\nThe chart shows on the card.\n',
  'work/SS-040/wireframe.html': '<!doctype html><link rel="stylesheet" href="kit/devices.css"><script src="kit/devices.js"></script><script>document.title = "ran"</script><img src="shots/home.png"><p>Card</p>',
  'work/SS-040/kit/devices.css': 'body { color: gray; }',
  'work/SS-040/kit/devices.js': 'alert(1)',
  'work/SS-040/shots/home.png': 'png bytes',
  'work/SS-040/decisions/D-01.md': DECISION('01', 'Which chart first'),
  'work/SS-040/decisions/D-02.md': DECISION('02', 'Which colour', 'Choice: B\nDecided: 2026-12-01\nNote: grays only\n'),
  'work/SS-042/item.md': '# SS-042: Streak badge\n\nBug\n\n## Current behavior\n\nStreaks break at midnight.\n\n## Desired behavior\n\nThey survive midnight.\n\n## Definition of done\n\nA streak survives midnight.\n',
  'work/SS-044/item.md': '# SS-044: Pick a tint\n\nEnhancement\n\n## Desired behavior\n\nDepends on: SS-040.\n\nThe person picks a tint.\n\n## Desired user experience and UI\n\nNo UI change.\n',
  'work/SS-044/decisions/D-01.md': DECISION('01', 'Which tint'),
  'work/SS-039/item.md': '# SS-039: Old finished\n\nEnhancement\n\n## Desired behavior\n\nDone long ago.\n',
};

// Playout's own format: Open-era statuses, an Area column, no declaration.
const PLAYOUT = {
  'BACKLOG.md': [
    '# Backlog', '', '| ID | Title | Type | Area | Status |', '| --- | --- | --- | --- | --- |',
    '| [PL-001](work/PL-001/) | Faster start | Enhancement | Server | Open |',
    '| [PL-002](work/PL-002/) | Fix the lock | Bug | Store | In progress |', '',
  ].join('\n'),
  'work/PL-001/item.md': '# PL-001: Faster start\n\nEnhancement\n\n## Desired behavior\n\nPlayout starts in under a second.\n',
  // Its description holds only a scenario: the summary is the scenario's name, never the Current behavior.
  'work/PL-002/item.md': '# PL-002: Fix the lock\n\nBug\n\n## Current behavior\n\nThe lock sticks.\n\n## Desired behavior\n\n```gherkin\nScenario: The lock frees itself\n  Given a stuck lock\n```\n\n## Definition of done\n\nNo lock sticks.\n',
};

const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');

/** A shared server on a ShapeShiftr2-format project, a second Playout-format project, and the phone signed in. */
async function setup(t, files = SHAPESHIFTR) {
  const w = await world(t, { share: true, files, deps: { packages } });
  const other = tempDir(t);
  write(other, { ...projectFiles({ name: 'Playout itself' }), ...PLAYOUT });
  addProject(other);
  const phone = await join(w.server, { name: 'Mira', seat: 'product' });
  const projects = (await call(w.server, 'GET', '/api/projects')).json;
  const q = projects.find((x) => x.id !== w.p).id;
  return { ...w, other, q, phone, get: (url) => call(w.server, 'GET', url, { remote, cookie: phone }), post: (url, body) => call(w.server, 'POST', url, { remote, cookie: phone, body }) };
}

test('every project\'s backlog: each project shows its counts, and its items come in priority order with a one-line summary', async (t) => {
  const { p, q, get } = await setup(t);
  const all = await get('/api/backlogs');
  assert.equal(all.status, 200, all.text);
  const byId = Object.fromEntries(all.json.projects.map((x) => [x.id, x]));
  assert.deepEqual(byId[p].backlogs.map((b) => b.counts), [{ items: 4, statuses: { 'Needs decision': 2, Queued: 1, Done: 1 }, openDecisions: 2, warnings: 0 }]);
  assert.deepEqual(byId[q].backlogs.map((b) => b.counts), [{ items: 2, statuses: { Open: 1, 'In progress': 1 }, openDecisions: 0, warnings: 0 }]);
  assert.equal(byId[q].name, 'Playout itself');
  assert.match(byId[p].backlogs[0].revision, /^[0-9a-f]{64}$/);

  const shape = (rows) => rows.map(({ id, title, type, status, area, summary }) => ({ id, title, type, status, area, summary }));
  const ss = (await get(`/api/projects/${p}/backlog`)).json;
  assert.deepEqual(shape(ss.rows), [
    { id: 'SS-040', title: 'Coach charts', type: 'Enhancement', status: 'Needs decision', area: undefined, summary: 'Coaches see a chart of each client\'s week.' },
    { id: 'SS-042', title: 'Streak badge', type: 'Bug', status: 'Queued', area: undefined, summary: 'They survive midnight.' },
    { id: 'SS-044', title: 'Pick a tint', type: 'Enhancement', status: 'Needs decision', area: undefined, summary: 'The person picks a tint.' },
    { id: 'SS-039', title: 'Old finished', type: 'Enhancement', status: 'Done', area: undefined, summary: 'Done long ago.' },
  ]);
  assert.deepEqual(ss.finished, ['Done', 'Installed', 'Deployed']);
  const pl = (await get(`/api/projects/${q}/backlog`)).json;
  assert.deepEqual(shape(pl.rows), [
    { id: 'PL-001', title: 'Faster start', type: 'Enhancement', status: 'Open', area: 'Server', summary: 'Playout starts in under a second.' },
    { id: 'PL-002', title: 'Fix the lock', type: 'Bug', status: 'In progress', area: 'Store', summary: 'The lock frees itself' },
  ]);
});

test('one item in full: its sections, each decision with options, recommendation and answer, and its files served so no script runs', async (t) => {
  const { p, dir, get, server } = await setup(t);
  const item = (await get(`/api/projects/${p}/backlog/SS-040`)).json;
  assert.equal(item.description, 'Coaches see a chart of each client\'s week.\n\n```gherkin\nScenario: A chart\n```');
  assert.equal(item.experience, 'One chart per card.');
  assert.equal(item.done, 'The chart shows on the card.');
  assert.deepEqual(item.sections.map((s) => s.heading), ['Desired behavior', 'Desired user experience and UI', 'Definition of done']);
  assert.deepEqual(item.problems, []);
  const [d1, d2] = item.decisions;
  assert.deepEqual({ id: d1.id, status: d1.status, options: d1.options, recommendation: d1.recommendation, recommendationWhy: d1.recommendationWhy, outcome: d1.outcome }, {
    id: 'D-01', status: 'Open', options: [{ letter: 'A', text: 'Weekly. One chart a week.' }, { letter: 'B', text: 'Monthly' }], recommendation: 'A', recommendationWhy: 'Coaches plan by week.', outcome: 'open',
  });
  assert.match(d1.revision, /^[0-9a-f]{64}$/);
  assert.deepEqual(d2.answer, { choice: 'B', own: null, decided: '2026-12-01', note: 'grays only', unknown: [] });
  assert.deepEqual(item.files, { wireframe: 'wireframe.html', current: null, images: ['shots/home.png'] });
  const bug = (await get(`/api/projects/${p}/backlog/SS-042`)).json;
  assert.deepEqual([bug.current, bug.description], ['Streaks break at midnight.', 'They survive midnight.']);

  const files = `/api/projects/${p}/item-files/${item.repo}/SS-040`;
  const page = await get(`${files}/wireframe.html`);
  assert.equal(page.status, 200, page.text);
  assert.match(page.headers['content-type'], /^text\/html/);
  const policy = page.headers['content-security-policy'];
  assert.match(policy, /^sandbox allow-same-origin;/);
  assert.doesNotMatch(policy, /allow-scripts|script-src/);
  assert.match(policy, /default-src 'none'/, 'no script and nothing from another site');
  assert.equal(page.text, SHAPESHIFTR['work/SS-040/wireframe.html'], 'served as written');
  assert.equal((await get(`${files}/kit/devices.css`)).status, 200, 'its styles load');
  assert.equal((await get(`${files}/shots/home.png`)).headers['content-type'], 'image/png');
  fs.writeFileSync(path.join(dir, 'work/SS-040/shots/new.avif'), 'avif');
  assert.equal((await get(`${files}/shots/new.avif`)).headers['content-type'], 'image/avif');
  // Never a script, a decision or anything outside the item's folder, even through a link.
  fs.writeFileSync(path.join(dir, 'secret.png'), 'outside');
  try { fs.symlinkSync(path.join(dir, 'secret.png'), path.join(dir, 'work/SS-040/shots/leak.png')); } catch (error) {
    if (error.code !== 'EPERM') throw error; // file links need privileges here: leak.png is then simply not there
    t.diagnostic('file links need privileges here, so leak.png is not a link');
  }
  for (const bad of ['kit/devices.js', 'decisions/D-01.md', 'shots/leak.png', '..%2F..%2Fsecret.png', '.hidden.png', 'nothing.png']) {
    assert.equal((await get(`${files}/${bad}`)).status, bad.startsWith('..') ? 400 : 404, bad);
  }
  assert.equal((await get(`/api/projects/${p}/item-files/${item.repo}/SS-040/../../secret.png`)).status, 400);
  assert.equal((await call(server, 'GET', `${files}/wireframe.html`)).status, 200, 'the desktop reads them too');
});

test('first valid answer wins: the second is refused with the saved answer and its own text back unchanged', async (t) => {
  const { p, dir, post, get, server } = await setup(t);
  const [d1] = (await get(`/api/projects/${p}/backlog/SS-044`)).json.decisions;
  const route = `/api/projects/${p}/backlog/SS-044/decisions/D-01`;
  const first = await post(route, { base: d1.revision, choice: 'Other', own: 'Gray, then\n  a softer gray' });
  assert.equal(first.status, 200, first.text);
  const saved = read(dir, 'work/SS-044/decisions/D-01.md');

  const theirs = '  Blue \u{1F499}, not gray.\n\nReally.';
  const second = await call(server, 'POST', route, { body: { base: d1.revision, choice: 'Other', own: theirs } });
  assert.equal(second.status, 409);
  assert.equal(second.json.current.answer.own, 'Gray, then\n  a softer gray', 'the saved answer is shown');
  assert.deepEqual(second.json.draft, { choice: 'Other', own: theirs }, 'its own text comes back unchanged');
  // From the newest revision too: the decision is answered, and the first answer still stands.
  const fresh = await call(server, 'POST', route, { body: { base: second.json.current.revision, choice: 'A', note: 'mine' } });
  assert.equal(fresh.status, 409);
  assert.equal(fresh.json.reason, 'decided');
  assert.equal(fresh.json.current.answer.own, 'Gray, then\n  a softer gray');
  assert.deepEqual(fresh.json.draft, { choice: 'A', note: 'mine' });
  assert.equal(read(dir, 'work/SS-044/decisions/D-01.md'), saved, 'nothing was written');
});

test('answer with own words or a note: the file records answer, date and note; the last open decision moves the item', async (t) => {
  const { p, dir, post, get } = await setup(t);
  const [d1] = (await get(`/api/projects/${p}/backlog/SS-040`)).json.decisions;
  const answered = await post(`/api/projects/${p}/backlog/SS-040/decisions/D-01`, { base: d1.revision, choice: 'B', note: 'only for coaches' });
  assert.equal(answered.status, 200, answered.text);
  assert.equal(read(dir, 'work/SS-040/decisions/D-01.md'), DECISION('01', 'Which chart first', `\nChoice: B\nDecided: ${today()}\nNote: only for coaches\n`));
  assert.deepEqual(answered.json.status, { changed: true, from: 'Needs decision', to: 'Queued' }, 'its last open decision: the item waits again');
  assert.match(read(dir, 'BACKLOG.md'), /\| \[SS-040\]\(work\/SS-040\/\) \| Coach charts \| Enhancement \| Queued \|/);

  const [tint] = (await get(`/api/projects/${p}/backlog/SS-044`)).json.decisions;
  const own = await post(`/api/projects/${p}/backlog/SS-044/decisions/D-01`, { base: tint.revision, choice: 'Other', own: 'B\nbut darker', working: true });
  assert.equal(own.status, 200, own.text);
  assert.match(read(dir, 'work/SS-044/decisions/D-01.md'), new RegExp(`## Answer\n\nChoice: Other\nOwn answer:\n    B\n    but darker\nDecided: ${today()}\n$`));
  assert.deepEqual(own.json.status, { changed: true, from: 'Needs decision', to: 'In progress' }, 'an agent is on it');
  assert.equal(own.json.decision.answer.own, 'B\nbut darker');
});

test('a stale answer: nothing is written and the newer decision comes back', async (t) => {
  const { p, dir, post, get } = await setup(t);
  const [d1] = (await get(`/api/projects/${p}/backlog/SS-040`)).json.decisions;
  const edited = DECISION('01', 'Which chart first').replace('- B: Monthly', '- B: Monthly\n- C: Daily');
  fs.writeFileSync(path.join(dir, 'work/SS-040/decisions/D-01.md'), edited); // an agent adds an option
  const late = await post(`/api/projects/${p}/backlog/SS-040/decisions/D-01`, { base: d1.revision, choice: 'A' });
  assert.equal(late.status, 409);
  assert.equal(late.json.reason, 'stale');
  assert.deepEqual(late.json.current.options.map((o) => o.letter), ['A', 'B', 'C']);
  assert.equal(late.json.current.text, edited);
  assert.equal(read(dir, 'work/SS-040/decisions/D-01.md'), edited);
  assert.match(read(dir, 'BACKLOG.md'), /Coach charts \| Enhancement \| Needs decision \|/);
});

test('live changes: the phone hears which items changed within two seconds, whoever changed them', async (t) => {
  const { p, dir, server, phone } = await setup(t);
  const stream = listen(t, server, `?project=${p}`, { remote, cookie: phone });
  await stream.opened;
  const backlog = path.join(dir, 'BACKLOG.md');
  await watching(stream, () => fs.writeFileSync(backlog, fs.readFileSync(backlog)), (events) => events.find((e) => e.event === 'backlog' && e.data.items.length === 0), 'the watcher');
  for (const [what, item, change] of [
    ['an editor changes a wireframe', 'SS-040', () => fs.writeFileSync(path.join(dir, 'work/SS-040/wireframe.html'), '<p>new</p>')],
    ['an agent answers a decision', 'SS-044', () => fs.writeFileSync(path.join(dir, 'work/SS-044/decisions/D-01.md'), DECISION('01', 'Which tint', '\nChoice: A\nDecided: 2026-12-04\n'))],
    ['desktop Playout moves a status', 'SS-042', () => call(server, 'POST', `/api/projects/${p}/backlog/SS-042/status`, { body: { from: 'Queued', to: 'In progress' } })],
  ]) {
    const before = stream.events.length;
    const started = Date.now();
    change();
    await stream.until((events) => events.slice(before).find((e) => e.event === 'backlog' && (e.data.items ?? [e.data.item]).includes(item)), what);
    assert.ok(Date.now() - started < 2000, `${what}: heard in ${Date.now() - started} ms`);
  }
});

test('bad files and bad input: the broken item comes with a warning, the rest load; invalid answers are refused and nothing is written', async (t) => {
  const files = {
    ...SHAPESHIFTR,
    'BACKLOG.md': SHAPESHIFTR['BACKLOG.md'].replace('| [SS-039]', '| [SS-050](work/SS-050/) | No folder | Bug | Queued |\n| [SS-051](work/SS-051/) | No item file | Bug | Queued |\n| [SS-039]'),
    'work/SS-051/notes.txt': 'no item.md here',
    'work/SS-040/decisions/D-03.md': '# D-03: Broken\n\nStatus: Open\n\n## Question\nNo options section follows.\n',
  };
  const { p, dir, post, get } = await setup(t, files);
  const list = (await get(`/api/projects/${p}/backlog`)).json;
  const rows = Object.fromEntries(list.rows.map((r) => [r.id, r]));
  assert.deepEqual(list.rows.map((r) => r.id), ['SS-040', 'SS-042', 'SS-044', 'SS-050', 'SS-051', 'SS-039']);
  assert.deepEqual(rows['SS-050'].problems, ['work/SS-050/ is missing']);
  assert.deepEqual(rows['SS-051'].problems, ['work/SS-051/item.md is missing']);
  assert.equal(rows['SS-042'].summary, 'They survive midnight.', 'the rest load');
  const item = (await get(`/api/projects/${p}/backlog/SS-040`)).json;
  const broken = item.decisions.find((d) => d.id === 'D-03');
  assert.equal(broken.outcome, 'invalid');
  assert.match(broken.problems.join(), /## Question, ## Options, ## Answer/);
  assert.equal(item.decisions.find((d) => d.id === 'D-01').outcome, 'open', 'its other decisions load');
  const missing = (await get(`/api/projects/${p}/backlog/SS-051`)).json;
  assert.deepEqual(missing.problems, ['work/SS-051/item.md is missing']);

  const all = (await get('/api/backlogs')).json.projects.find((x) => x.id === p);
  assert.equal(all.backlogs[0].counts.warnings, 3, 'two rows and one decision');

  const before = { decision: read(dir, 'work/SS-040/decisions/D-01.md'), backlog: read(dir, 'BACKLOG.md') };
  const [d1] = item.decisions;
  const route = `/api/projects/${p}/backlog/SS-040/decisions/D-01`;
  for (const [body, reason] of [
    [{ choice: 'Other', own: '' }, /your own words/],
    [{ choice: 'Other', own: '   \n\t ' }, /your own words/],
    [{ choice: 'Other', own: 'x'.repeat(4001) }, /at most 4000 characters/],
    [{ choice: 'A', note: 'x'.repeat(4001) }, /at most 4000 characters/],
    [{ choice: 'A', note: '   ' }, /A note needs words/],
    [{ choice: '' }, /Pick one of the options/],
    [{ choice: '   ' }, /Pick one of the options/],
    [{}, /Pick one of the options/],
    [{ choice: 'Z' }, /"Z" is not one of this decision's options/],
    [{ choice: 'A', note: 'two\nlines' }, /A note is one line/],
  ]) {
    const refused = await post(route, { base: d1.revision, ...body });
    assert.equal(refused.status, 400, `${JSON.stringify(body).slice(0, 60)}: ${refused.text}`);
    assert.match(refused.json.error, reason);
  }
  const fixme = await post(`/api/projects/${p}/backlog/SS-040/decisions/D-03`, { base: broken.revision, choice: 'A' });
  assert.equal(fixme.status, 409);
  assert.match(fixme.json.error, /cannot be answered until it is fixed/);
  assert.deepEqual({ decision: read(dir, 'work/SS-040/decisions/D-01.md'), backlog: read(dir, 'BACKLOG.md') }, before, 'nothing was written');
});

test('a malformed row: the backlog is shown read only with its warning, every row still loads, and nothing can be answered', async (t) => {
  const files = { ...SHAPESHIFTR, 'BACKLOG.md': SHAPESHIFTR['BACKLOG.md'].replace('| Streak badge | Bug | Queued |', '| Streak badge | Bug |') };
  const { p, dir, post, get } = await setup(t, files);
  const list = (await get(`/api/projects/${p}/backlog`)).json;
  assert.equal(list.readOnly, true);
  assert.match(list.problems.join(), /SS-042 has 3 cells, the header has 4/);
  assert.deepEqual(list.rows.map((r) => r.id), ['SS-040', 'SS-042', 'SS-044', 'SS-039']);
  assert.match(list.rows[1].problems.join(), /row has 3 cells/);
  const [d1] = (await get(`/api/projects/${p}/backlog/SS-040`)).json.decisions;
  const before = read(dir, 'work/SS-040/decisions/D-01.md');
  const refused = await post(`/api/projects/${p}/backlog/SS-040/decisions/D-01`, { base: d1.revision, choice: 'A' });
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /cannot be changed until it is fixed/);
  assert.equal(read(dir, 'work/SS-040/decisions/D-01.md'), before);
});

test('without the access key, or with a wrong one, another device reads nothing and writes nothing', async (t) => {
  const { p, dir, server, get } = await setup(t);
  const [d1] = (await get(`/api/projects/${p}/backlog/SS-040`)).json.decisions;
  const before = { decision: read(dir, 'work/SS-040/decisions/D-01.md'), backlog: read(dir, 'BACKLOG.md') };
  const answer = { base: d1.revision, choice: 'A' };
  const routes = [
    ['GET', '/api/backlogs'], ['GET', `/api/projects/${p}/backlog`], ['GET', `/api/projects/${p}/backlog/SS-040`],
    ['GET', `/api/projects/${p}/item-files/${path.basename(dir)}/SS-040/wireframe.html`], ['GET', `/api/events?project=${p}`],
    ['POST', `/api/projects/${p}/backlog/SS-040/decisions/D-01`, answer], ['POST', `/api/projects/${p}/backlog/SS-042/status`, { from: 'Queued', to: 'Done' }],
  ];
  for (const [method, url, body] of routes) {
    for (const [how, query, cookie] of [['no key', '', undefined], ['a wrong key', 'key=wrong', undefined], ['a made-up session', '', 'playout_session=forged']]) {
      const sep = url.includes('?') ? '&' : '?';
      const response = await call(server, method, query ? `${url}${sep}${query}` : url, { remote, cookie, body });
      assert.equal(response.status, 401, `${method} ${url} with ${how}: ${response.text}`);
    }
  }
  // The right key alone opens the way in, not the backlog: a name and a seat first.
  const halfway = await call(server, 'POST', `/api/projects/${p}/backlog/SS-040/decisions/D-01?key=${keyOf(server)}`, { remote, body: answer });
  assert.equal(halfway.status, 401);
  assert.deepEqual({ decision: read(dir, 'work/SS-040/decisions/D-01.md'), backlog: read(dir, 'BACKLOG.md') }, before, 'nothing was written');
});

test('with sharing off, another device is refused even with an old key', async (t) => {
  const { server, p } = await world(t, { files: SHAPESHIFTR, deps: { packages } });
  for (const url of ['/api/backlogs', `/api/projects/${p}/backlog/SS-040`]) {
    assert.equal((await call(server, 'GET', `${url}?key=anything`, { remote })).status, 401, url);
  }
  assert.equal((await call(server, 'GET', '/api/backlogs')).status, 200, 'this Mac reads without a key');
});

test('a summary comes only from the description: on a copy of this repository\'s own backlog none is another section\'s line', (t) => {
  useHome(t);
  const dir = tempDir(t);
  const here = path.resolve(import.meta.dirname, '../..');
  fs.cpSync(path.join(here, 'BACKLOG.md'), path.join(dir, 'BACKLOG.md'));
  fs.cpSync(path.join(here, 'work'), path.join(dir, 'work'), { recursive: true });
  write(dir, projectFiles());
  const { rows } = readBacklog(dir);
  assert.ok(rows.length > 20, `read ${rows.length} rows`);
  for (const row of rows) {
    assert.ok(row.summary, `${row.id} has a summary`);
    assert.doesNotMatch(row.summary, /^(No UI change|Depends on:|Decision needed:|Runs in parallel)/, `${row.id}: ${row.summary}`);
  }
});
