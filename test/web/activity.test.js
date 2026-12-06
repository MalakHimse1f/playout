// PL-216: the top bar's Agent activity, and the one working sign every agent job shows.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { ago, announcement, elapsed, insidePlayout, merge, ordered, rowWords, unseen } from '../../src/web/js/activity-model.js';

const read = (file) => readFileSync(new URL(`../../src/web/${file}`, import.meta.url), 'utf8');
const NOW = Date.parse('2026-12-05T12:00:00Z');
const at = (minutes) => new Date(NOW - minutes * 60_000).toISOString();
const row = (id, state, startedAgo, endedAgo, more = {}) => ({ id, label: id, state, started: at(startedAgo), ...(endedAgo === null ? {} : { ended: at(endedAgo) }), ...more });

test('running jobs come first, oldest first; then the ones that ended in the last hour, newest first, at most ten', () => {
  const rows = [
    row('old-done', 'done', 200, 90, {}),
    row('r2', 'running', 2, null),
    row('d1', 'done', 30, 4),
    row('r1', 'running', 5, null),
    row('f1', 'failed', 20, 1),
    ...Array.from({ length: 12 }, (_, i) => row(`e${i}`, 'stopped', 50, 10 + i)),
  ];
  const list = ordered(rows, NOW);
  assert.deepEqual(list.slice(0, 4).map((r) => r.id), ['r1', 'r2', 'f1', 'd1']);
  assert.equal(list.length, 12, 'two running and ten recent');
  assert.ok(!list.some((r) => r.id === 'old-done'), 'an hour after it ended a job is gone');
});

test('the stream\'s whole list replaces, and one job is put in its place', () => {
  let rows = merge(undefined, { jobs: [row('a', 'running', 3, null)] }, NOW);
  rows = merge(rows, { job: row('b', 'running', 1, null) }, NOW);
  rows = merge(rows, { job: row('a', 'done', 3, 0) }, NOW);
  assert.deepEqual(rows.map((r) => [r.id, r.state]), [['b', 'running'], ['a', 'done']]);
  assert.deepEqual(merge(rows, { nothing: true }, NOW), rows);
});

test('the dot counts jobs that ended after the panel was last opened', () => {
  const rows = [row('a', 'running', 3, null), row('b', 'done', 9, 5), row('c', 'failed', 9, 1)];
  assert.deepEqual(unseen(rows, at(3)).map((r) => r.id), ['c']);
  assert.deepEqual(unseen(rows, at(0)), []);
});

test('a row says where, what it is doing and for how long, or how it ended', () => {
  const running = rowWords(row('a', 'running', 3, null, { project: 'Pennywise', feature: 'refactor-onboarding', step: 'Reading App Store reviews for YNAB' }), NOW + 5_000);
  assert.deepEqual(running, { where: 'Pennywise / refactor-onboarding', doing: 'Reading App Store reviews for YNAB', time: '3m 05s' });
  assert.equal(rowWords(row('a', 'running', 0, null, { stopping: true, step: 'x' }), NOW).doing, 'Stopping');
  assert.deepEqual(rowWords(row('b', 'failed', 9, 4, { project: 'P', error: 'not signed in' }), NOW), { where: 'P', doing: 'Failed: not signed in', time: '4 min ago' });
  assert.deepEqual([elapsed(40_000), elapsed(3_905_000), ago(20_000), ago(7_300_000)], ['40s', '1h 05m', 'just now', '2 h ago']);
});

test('Open goes only to a page of this Playout', () => {
  assert.ok(insidePlayout('/p/a/f/b/concepts'));
  for (const out of ['//evil.example', 'https://evil.example', '/\\evil', '/p/../x', 'javascript:alert(1)', undefined]) assert.equal(insidePlayout(out), false, String(out));
  const panel = read('js/activity.js');
  assert.match(panel, /insidePlayout\(row\.open\) \? row\.open : '\/'/);
  assert.match(panel, /'No agents are working\.'/);
  assert.match(panel, /row\.stoppable && getState\(\)\.me\?\.owner !== false/, 'Stop is the owner\'s');
});

test('the activity button is on every top bar, next to Ask', () => {
  assert.match(read('js/chrome.js'), /activityButton\(this\.cleanups\), askButton\(this\.cleanups\)/);
  assert.match(read('js/state.js'), /activity: \(data\) => set\(\{ activity: merge\(state\.activity, data\) \}\)/);
  assert.match(read('index.html'), /css\/activity\.css/);
  assert.match(read('css/activity.css'), /@media \(max-width: 640px\)[\s\S]*\.pop\.act-pop \{[\s\S]*bottom: 0/, 'a sheet on a phone');
});

test('a concept tab, an Ask change, autopilot, Make it work, refactor research and kit agents use the one working sign', () => {
  for (const file of ['js/autopilot.js', 'js/refactor.js', 'js/concepts/canvas.js', 'js/ask.js', 'js/activity.js', 'js/settings/kit-create.js', 'js/settings/kit-review.js', 'js/settings/kit-threads.js', 'js/settings/profile.js']) {
    const text = read(file);
    assert.match(text, /spinner\(\)/, file);
    assert.doesNotMatch(text, /i\.ap-spin/, file);
  }
  assert.doesNotMatch(read('js/ask.js'), /entry\.state === 'running'\) \{\s*body = h\('div\.ak-run',\s*h\('p\.ak-wait', h\('span\.su-pulse'/);
  const canvas = read('js/concepts/canvas.js');
  assert.match(canvas, /markWorking\(tab, on\)/, 'a concept tab a change works on');
  assert.match(canvas, /appRun\(getState\(\)\.job, n\)\?\.state === 'running'/, 'and the tab of a concept Make it work is building');
  const css = read('css/concepts.css') + read('css/autopilot.css');
  assert.doesNotMatch(css, /content: "working…"/);
  assert.doesNotMatch(css, /\.ap-spin/);
  assert.match(read('css/app.css'), /^\.wk-spin[,\s{]/m);
});

test('a job that ends while I am on a page is said aloud once, by name and outcome; the list a page opens with is not', () => {
  const before = [row('a', 'running', 3, null, { label: 'Drawing concepts' }), row('b', 'running', 2, null, { label: 'Researching the refactor' }), row('c', 'done', 9, 5)];
  const after = [row('b', 'running', 2, null, { label: 'Researching the refactor' }), row('a', 'failed', 3, 0, { label: 'Drawing concepts', error: 'not signed in' }), row('c', 'done', 9, 5)];
  assert.equal(announcement(before, after), 'Drawing concepts: Failed: not signed in.');
  assert.equal(announcement(after, after), '');
  assert.equal(announcement(undefined, after), '', 'what a page opens with is not news');
  assert.equal(announcement(before, [...after, row('d', 'done', 1, 0, { label: 'Building SS-1' })]), 'Drawing concepts: Failed: not signed in.', 'a job never seen running is not said');
  // PL-370: a run that ends waiting for people is not said to be done, as its row does not show it so
  const waiting = { stage: 'decisions', reason: 'facts', why: 'the facts need a confirmed answer' };
  assert.equal(announcement(before, [row('a', 'done', 3, 0, { label: 'Drawing the decisions', waiting })]), 'Drawing the decisions: Waiting for people.');
  assert.equal(rowWords(row('a', 'done', 3, 0, { waiting }), NOW).doing, 'Waiting for people');
  const panel = read('js/activity.js');
  assert.match(panel, /role: 'status', 'aria-live': 'polite'/, 'one polite live region');
  assert.match(panel, /announcement\(/);
});

test('the panel is a labelled dialog that takes the focus, so the keyboard can reach its rows; Escape closes it', () => {
  const panel = read('js/activity.js');
  assert.match(panel, /setAttribute\('aria-label', 'Agent activity'\)/, 'the dialog has a name');
  assert.match(panel, /h\('div\.act', \{ attrs: \{ tabindex: '-1'/, 'the panel itself takes the focus, whatever rows it has');
  assert.match(read('js/ui.js'), /e\.key === 'Escape'[^\n]*close\(\)/);
});

test('on a phone the sheet is the screen\'s width, however narrow', () => {
  assert.match(read('css/activity.css'), /@media \(max-width: 640px\)[\s\S]*\.pop\.act-pop \{[\s\S]*min-width: 0 !important/);
});

test('builds, reviews and backlog markers that show work under way use the one working sign', () => {
  const app = read('css/app.css');
  const shared = /([^{}]*)\{[^{}]*animation: spin \.8s linear infinite; \}\n\/\* end of the working sign \*\//.exec(app);
  assert.ok(shared, 'one rule says how the working sign looks');
  for (const marker of ['.wk-spin', '.job-dot', '.mk[data-s="running"]', '.bl-g[data-s="inflight"]', '.bl-progress li.running i', '.bl-state[data-s="building"] i']) {
    assert.ok(shared[1].includes(marker), `${marker} takes the working sign`);
  }
  const backlog = read('css/backlog.css');
  assert.doesNotMatch(app + backlog, /animation: breathe/, 'no running marker breathes any more');
  assert.doesNotMatch(backlog, /animation: spin/, 'the backlog has no spinner of its own');
  assert.doesNotMatch(backlog, /bl-blink/);
  assert.match(read('js/backlog/list.js'), /h\('span\.tag\.ink', spinner\(\), 'in flight'\)/);
});
