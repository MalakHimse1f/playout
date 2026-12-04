// This repository's checker (work/check.mjs) in the agreed format: header-based table with an optional Area,
// decisions/ folders, Choice Other with Own answer, the em dash skip for the person's own words, and the light shape
// of a Queued imported item. Run on throwaway copies only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { tempDir, write } from './helpers.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const fence = '```';
const bug = (id, title, goal = 'It works.') => `# ${id}: ${title}\n\nBug\n\n## Current behavior\n\nIt breaks.\n\n## Desired behavior\n\n${goal}\n\n## Definition of done\n\n${fence}gherkin\nScenario: It works\n  Given a person\n  When they look\n  Then it works\n${fence}\n`;
const decision = (answer = '', question = 'Which one?') => `# D-01: Pick one\n\nStatus: ${answer ? 'Decided' : 'Open'}\n\n## Question\n${question}\n\n## Options\n- A: First. Cheap.\n- B: Second\n\nRecommendation: A. Cheaper.\n\n## Answer\n${answer}`;
const table = (rows, area = true) => `# Playout backlog\n\n## How this works\n\n- Prose.\n\n## Items\n\n| ID | Title | Type |${area ? ' Area |' : ''} Status |\n| --- | --- | --- |${area ? ' --- |' : ''} --- |\n${rows.map(([id, title, type, status, a = 'Core']) => `| [${id}](work/${id}/) | ${title} | ${type} |${area ? ` ${a} |` : ''} ${status} |`).join('\n')}\n`;

function check(t, files) {
  const dir = tempDir(t);
  write(dir, files);
  fs.mkdirSync(path.join(dir, 'src', 'core'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'work', 'check.mjs'), path.join(dir, 'work', 'check.mjs'));
  fs.copyFileSync(path.join(ROOT, 'src', 'core', 'backlog.js'), path.join(dir, 'src', 'core', 'backlog.js'));
  const run = spawnSync(process.execPath, [path.join(dir, 'work', 'check.mjs')], { encoding: 'utf8' });
  return { ok: run.status === 0, out: run.stdout + run.stderr };
}

test('the agreed format passes: Area column, decisions folders, own answers with an em dash, a light Queued item', (t) => {
  const result = check(t, {
    'BACKLOG.md': table([['PL-001', 'Coach charts', 'Bug', 'Needs decision'], ['PL-002', 'Streaks', 'Bug', 'Open'], ['PL-003', 'Imported', 'Bug', 'Open', '']]),
    'work/PL-001/item.md': bug('PL-001', 'Coach charts'),
    'work/PL-001/decisions/D-01.md': decision(),
    'work/PL-002/item.md': bug('PL-002', 'Streaks'),
    'work/PL-002/decisions/D-01.md': decision('\nChoice: Other\nOwn answer:\n    B, but with dates \u2014 every one.\n\n    Decided: not this line\nDecided: 2026-12-04\n'),
    'work/PL-003/item.md': '# PL-003: Imported\n\nBug\n\n## Source\n\nSS-041 in the ShapeShiftr2 backlog.\n\n## Desired behavior\n\nStreaks reset at midnight in the person\'s time zone.\n',
  });
  assert.ok(result.ok, result.out);
  assert.match(result.out, /OK: 3 items/);
});

test('the table is read by header with or without Area, and CRLF line endings', (t) => {
  const result = check(t, {
    'BACKLOG.md': table([['PL-001', 'One', 'Bug', 'Open']], false).replace(/\n/g, '\r\n'),
    'work/PL-001/item.md': bug('PL-001', 'One'),
  });
  assert.ok(result.ok, result.out);
});

test('a column the format does not name is kept, not reported', (t) => {
  const backlog = table([['PL-001', 'One', 'Bug', 'Open']]).replace('| Status |\n| --- | --- | --- | --- | --- |', '| Status | Owner |\n| --- | --- | --- | --- | --- | --- |').replace('| Open |', '| Open | Sam |');
  assert.match(backlog, /\| Owner \|\n.*\n.*\| Sam \|/);
  const result = check(t, { 'BACKLOG.md': backlog, 'work/PL-001/item.md': bug('PL-001', 'One') });
  assert.ok(result.ok, result.out);
});

test('what the format does not allow is reported', (t) => {
  const result = check(t, {
    'BACKLOG.md': table([['PL-001', 'Answered', 'Bug', 'Needs decision'], ['PL-002', 'Open question', 'Bug', 'Open'], ['PL-003', 'Bad choice', 'Bug', 'Open'], ['PL-004', 'Light but started', 'Bug', 'In progress'], ['PL-005', 'Dash', 'Bug', 'Needs decision']]),
    'work/PL-001/item.md': bug('PL-001', 'Answered'),
    'work/PL-001/decisions/D-01.md': decision('\nChoice: A\nDecided: 2026-12-04\n'),
    'work/PL-002/item.md': bug('PL-002', 'Open question'),
    'work/PL-002/decisions/D-01.md': decision(),
    'work/PL-003/item.md': bug('PL-003', 'Bad choice'),
    'work/PL-003/decisions/D-01.md': decision('\nChoice: C\nDecided: 2026-12-04\n'),
    'work/PL-004/item.md': '# PL-004: Light but started\n\nBug\n\n## Source\n\nSomewhere.\n\n## Desired behavior\n\nIt works.\n',
    'work/PL-005/item.md': bug('PL-005', 'Dash'),
    'work/PL-005/decisions/D-01.md': decision('', 'Which one \u2014 really?'),
  });
  assert.equal(result.ok, false);
  assert.match(result.out, /PL-001: Needs decision but every decision is answered; set its status back/);
  assert.match(result.out, /PL-002: has an open question but its status is Open, not Needs decision/);
  assert.match(result.out, /PL-003\/decisions\/D-01\.md: Choice C is not an option/);
  assert.match(result.out, /PL-004: item\.md must have these sections in order/, 'the light shape holds only while the item waits');
  assert.match(result.out, /PL-005\/decisions\/D-01\.md: contains an em dash/, 'outside the person\'s own words the rule stands');
});

test('this repository passes its own checker', () => {
  const run = spawnSync(process.execPath, [path.join(ROOT, 'work', 'check.mjs')], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});
