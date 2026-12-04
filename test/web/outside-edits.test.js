// What the desktop shows of an outside edit (docs/REPOSITORY-FORMAT.md section 6): a record that cannot be read is
// said on screen, not only in the console; an open dialog holds a valid change back two seconds at most; a refused
// choice stays with its decision until it is chosen again or dismissed, not only in a toast that goes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const read = (rel) => fs.readFileSync(new URL(`../../src/web/js/${rel}`, import.meta.url), 'utf8');

test('a feature that cannot be read again is said on screen, and what is on screen stays', () => {
  const state = read('state.js');
  const refresh = /\n  async refreshFeature\(([\s\S]*?)\n  \},/.exec(state)?.[1] ?? '';
  const caught = refresh.slice(refresh.lastIndexOf('catch (error)'));
  assert.match(caught, /problemNote\(sentence\(error\)\)/);
  assert.doesNotMatch(caught, /set\(/, 'the record and drafts on screen are kept');
  assert.match(read('live.js'), /export function problemNote\(text\) \{[\s\S]*?ms: 0/, 'until it reads again');
});

test('an open dialog holds a change back two seconds at most', () => {
  const live = read('live.js');
  const attempt = /\nfunction attempt\(\) \{([\s\S]*?)\n\}/.exec(live)?.[1] ?? '';
  const [, ms] = /busyNow === 'open' && waitingSince && Date\.now\(\) - waitingSince > (\d+)/.exec(attempt) ?? [];
  const [, every] = /setInterval\(attempt, (\d+)\)/.exec(attempt) ?? [];
  assert.ok(ms && every && Number(ms) + Number(every) + 120 < 2000, `${ms} + ${every} ms`);
  assert.match(attempt, /reloadWanted && !busyNow/, 'a newer Playout still never reloads over a dialog');
});

test('a refused choice stays with its decision until chosen again or dismissed', () => {
  const decide = read('steps/decide.js');
  assert.match(decide, /if \(note == null && sent\.refused\) refusedPick = \{ did, oid, text: sent\.refused \}/);
  assert.match(decide, /clear\(right, refusedNote\(d\),/);
  const note = /function refusedNote\(d\) \{([\s\S]*?)\n    \}/.exec(decide)?.[1] ?? '';
  assert.match(note, /'Dismiss'/);
  assert.match(note, /choose\(did, oid\)/);
  const choose = /\n    async function choose\(([\s\S]*?)\n    \}\n/.exec(decide)?.[1] ?? '';
  assert.ok(choose.includes('refusedPick'));
  assert.doesNotMatch(choose, /toast\(sent\.refused/, 'no longer only a toast that goes after 3.2 s');
});
