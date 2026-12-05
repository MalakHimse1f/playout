// PL-056 panel 1: one row per file, each opening its content or diff (item 9), and a summary that names each moved
// or rewritten file (item 10).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { proposalRows, summaryWords } from '../../src/web/js/adopt-rows.js';

const project = {
  id: 'project', kind: 'create', label: 'app', rel: '.playout/', text: '{}\n', why: 'Playout keeps the project\'s settings and records here.', decision: 'accept',
  parts: [
    { rel: '.playout/playout.json', kind: 'create', text: '{}\n', why: 'Settings.' },
    { rel: '.playout/PROJECT.md', kind: 'create', text: '# Habits\n', why: 'What the product is.' },
    { rel: '.playout/local.json', kind: 'rewrite', text: '{ "v": 1 }\n', diff: [{ op: '+', text: '"folders"' }], why: 'Merged.' },
  ],
};
const tracking = { id: 'tracking', kind: 'create', label: 'app', rel: '.playout/.gitignore', why: 'Tells Git.', decision: 'accept', parts: [{ rel: '.playout/.gitignore', kind: 'create', text: '*\n' }, { rel: '.playout/.gitattributes', kind: 'create', text: '* text\n' }] };
const move = { id: 'move:app', kind: 'move', label: 'app', rel: 'BACKLOG.md', to: 'BACKLOG.before-playout.md', text: '# Old\n', why: 'Not shared format.', decision: 'accept' };
const backlog = { id: 'backlog:app', kind: 'create', label: 'app', rel: 'BACKLOG.md', text: '# Habits backlog\n', why: 'The backlog.', decision: 'accept' };

test('one row per file, each with its own content or diff, sharing its change\'s answer', () => {
  const rows = proposalRows([project, tracking, move, backlog]);
  assert.deepEqual(rows.map((r) => [r.rel, r.kind, r.change.id]), [
    ['.playout/playout.json', 'create', 'project'], ['.playout/PROJECT.md', 'create', 'project'], ['.playout/local.json', 'rewrite', 'project'],
    ['.playout/.gitignore', 'create', 'tracking'], ['.playout/.gitattributes', 'create', 'tracking'],
    ['BACKLOG.md', 'move', 'move:app'], ['BACKLOG.md', 'create', 'backlog:app'],
  ]);
  for (const r of rows) assert.ok(r.kind === 'rewrite' ? r.diff?.length : typeof r.text === 'string', `${r.rel} opens its content or diff`);
  assert.equal(rows.find((r) => r.rel === '.playout/.gitattributes').why, 'Tells Git.', 'a part without its own words takes its change\'s');
  assert.equal(rows[1].together, 3);
});

test('the summary names each moved or rewritten file, and says planning files are unchanged only when they are', () => {
  const moved = summaryWords([project, tracking, move, backlog], []);
  assert.deepEqual(moved.changed, [
    '.playout/local.json in "app" is rewritten: Merged.',
    'BACKLOG.md in "app" moves to BACKLOG.before-playout.md. Its bytes do not change.',
  ]);
  assert.equal(moved.counts, '5 created, 1 moved, 1 rewritten.');
  assert.doesNotMatch(moved.promise, /not changed/);
  assert.match(moved.promise, /Only the files named here change/);

  const plain = summaryWords([{ ...backlog }], []);
  assert.deepEqual(plain.changed, []);
  assert.match(plain.promise, /Your planning files are not changed/);

  const rows = { id: 'rows:app', kind: 'rewrite', label: 'app', rel: 'BACKLOG.md', why: 'Adds 1 row.', decision: 'accept', import: true };
  assert.deepEqual(summaryWords([{ ...move, decision: 'decline' }], [rows]).changed, ['BACKLOG.md in "app" is rewritten: Adds 1 row.']);
});

test('the page draws one row per file, names each moved or rewritten file in the summary, and keeps exclusions on the done card', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync(new URL('../../src/web/js/views/adopt.js', import.meta.url), 'utf8');
  assert.match(source, /const fileRows = proposalRows\(structure\);/);
  assert.match(source, /fileRows\.map\(fileRow\)/);
  assert.match(source, /const said = summaryWords\(structure, rewrites, importChanges\.filter\(\(c\) => c\.kind === 'create'\)\);/);
  assert.match(source, /said\.notMade\.map\(\(line\) => h\('li', line\)\)/, 'what will not be made is listed before Apply');
  assert.match(source, /said\.changed\.map\(\(line\) => h\('li', line\)\)/);
  assert.match(source, /h\('p\.ad-k', said\.promise\)/);
  assert.match(source, /round\.excluded\?\.length \? section\('done-excluded', h\('span', 'Not imported, with reasons '/);
  assert.match(source, /async function showLeft\(f\) \{[\s\S]*?\/file\?label=/, 'a file left alone opens with its content');
});

// Panel 2, item 4a: the summary counts only what will be made, and says what will not, with the reason.
test('the summary does not count a change that will not be made, and names it with the action it needs', () => {
  const structure = [
    { ...move, decision: 'postpone' },
    { ...backlog, needs: ['move:app'] },
    { ...project, decision: 'decline' },
    { ...tracking, needs: ['project'] },
  ];
  const said = summaryWords(structure, []);
  assert.equal(said.counts, '0 created, 0 moved, 0 rewritten.');
  assert.deepEqual(said.notMade, [
    'BACKLOG.md in "app": Not made: it needs moving BACKLOG.md aside, which you postponed.',
    '.playout/.gitignore in "app": Not made: it needs setting up .playout/, which you declined.',
  ]);
});

test('with no planning files the page skips the import question and goes to the summary', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync(new URL('../../src/web/js/views/adopt.js', import.meta.url), 'utf8');
  assert.match(source, /if \(d\.structureAnswered && !d\.noPlanning\) parts\.push\(importCard\(d\)\);/);
  assert.match(source, /if \(d\.structureAnswered && \(d\.import\.answer \|\| d\.noPlanning\)\) parts\.push\(summaryCard\(d, structure, importChanges, rewrites\)\);/);
});
