// This repository's checker (work/check.mjs) in the agreed format: header-based table with an optional Area,
// decisions/ folders, Choice Other with Own answer, the em dash skip for the person's own words, and the light shape
// of a Queued imported item. Run on throwaway copies only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { addProject } from '../../src/server/store.js';
import { projectFiles, tempDir, useHome, write } from './helpers.js';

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

test('a custom answer with a Note: line is reported (section 3.1: a custom answer has no Note)', (t) => {
  const result = check(t, {
    'BACKLOG.md': table([['PL-001', 'Noted', 'Bug', 'Open']]),
    'work/PL-001/item.md': bug('PL-001', 'Noted'),
    'work/PL-001/decisions/D-01.md': decision('\nChoice: Other\nOwn answer:\n    Both, side by side.\nDecided: 2026-12-04\nNote: and why\n'),
  });
  assert.equal(result.ok, false, result.out);
  assert.match(result.out, /PL-001\/decisions\/D-01\.md: .*custom answer has no "Note:"/);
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

test('an Open decision that is malformed still needs the item at Needs decision, and a folder named D-NN.md is reported', (t) => {
  const result = check(t, {
    'BACKLOG.md': table([['PL-001', 'Letters', 'Bug', 'Open']]),
    'work/PL-001/item.md': bug('PL-001', 'Letters'),
    'work/PL-001/decisions/D-01.md': decision().replace('- B: Second', '- A: Second'),
  });
  assert.equal(result.ok, false);
  assert.match(result.out, /PL-001: has an open question but its status is Open, not Needs decision/);
  const folder = check(t, {
    'BACKLOG.md': table([['PL-001', 'Folder', 'Bug', 'Open']]),
    'work/PL-001/item.md': bug('PL-001', 'Folder'),
    'work/PL-001/decisions/D-02.md/x.txt': 'not a decision',
  });
  assert.match(folder.out, /PL-001\/decisions\/D-02\.md: not a file/);
});

test('a decision spelled "status:open", or a folder named D-NN.md, is an open question the status must show', (t) => {
  const result = check(t, {
    'BACKLOG.md': table([['PL-001', 'Spelled', 'Bug', 'Open'], ['PL-002', 'Folder', 'Bug', 'Open']]),
    'work/PL-001/item.md': bug('PL-001', 'Spelled'),
    'work/PL-001/decisions/D-01.md': decision().replace('Status: Open', 'status:open'),
    'work/PL-002/item.md': bug('PL-002', 'Folder'),
    'work/PL-002/decisions/D-01.md/x.txt': 'not a decision',
  });
  assert.match(result.out, /PL-001: has an open question but its status is Open, not Needs decision/);
  assert.match(result.out, /PL-002: has an open question but its status is Open, not Needs decision/);
});

test('the checker counts every "Decision needed:" line as the server does, and a light item only while it waits', (t) => {
  const light = (id, title) => `# ${id}: ${title}\n\nBug\n\n## Source\n\nSomewhere.\n\n## Desired behavior\n\nIt works.\n`;
  const declared = table([['PL-001', 'Later line', 'Bug', 'Todo'], ['PL-002', 'No mark', 'Bug', 'Todo'], ['PL-003', 'Light todo', 'Bug', 'Todo']])
    .replace('- Prose.', '- Status is one of Todo, In progress, Needs decision, Done.\n- Done is finished.');
  const result = check(t, {
    'BACKLOG.md': declared,
    // Not at the start of the goal section: still an open question.
    'work/PL-001/item.md': bug('PL-001', 'Later line', 'It works.\n\nDecision needed: Weekly or monthly?'),
    // No question mark: an open question all the same, and the house rule is its own error.
    'work/PL-002/item.md': bug('PL-002', 'No mark', 'Decision needed: Weekly or monthly'),
    'work/PL-003/item.md': light('PL-003', 'Light todo'),
  });
  assert.equal(result.ok, false);
  assert.match(result.out, /PL-001: has an open question but its status is Todo, not Needs decision/);
  assert.match(result.out, /PL-002: has an open question but its status is Todo, not Needs decision/);
  assert.match(result.out, /PL-002: "Decision needed: Weekly or monthly" does not end in "\?"/);
  assert.match(result.out, /PL-003: item\.md must have these sections in order/, 'a light item is Queued, or Open where Open is used');
});

test('this repository passes its own checker', () => {
  const run = spawnSync(process.execPath, [path.join(ROOT, 'work', 'check.mjs')], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

// The guidance agents get (guidance/STEERING.md, guidance/stages/build.md, skills/playout/SKILL.md) is followed to the
// letter on a throwaway Playout project: the checker passes after the question is filed, and again after a person
// answers with the command the guidance names.
const GUIDES = ['guidance/STEERING.md', 'guidance/stages/build.md', 'skills/playout/SKILL.md'];
const guide = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const playout = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'bin', 'playout.js'), ...args], { encoding: 'utf8', env: process.env, timeout: 60_000 });

test('the guidance names only commands that exist, and gives one shape for a decision file', () => {
  const help = playout('--help').stdout;
  for (const rel of GUIDES) {
    for (const [, name] of guide(rel).matchAll(/`playout ([a-z]+)\b/g)) assert.match(help, new RegExp(`^  ${name} `, 'm'), `${rel} names "playout ${name}", which does not exist`);
  }
  const shape = (rel) => guide(rel).match(/`{3}\n([ \t]*)# D-NN:[\s\S]*?`{3}/)?.[0].replace(/^[ \t]+/gm, '');
  assert.ok(shape('guidance/STEERING.md'));
  assert.equal(shape('skills/playout/SKILL.md'), shape('guidance/STEERING.md'));
  assert.match(guide('guidance/stages/build.md'), /Status cell set to `Needs decision`/);
  // Until a person can answer a shared decision in Playout's Decide step, the guidance names only what exists.
  for (const rel of ['guidance/STEERING.md', 'skills/playout/SKILL.md']) {
    assert.doesNotMatch(guide(rel), /answers in Playout/, rel);
    assert.match(guide(rel), /`playout answer [^`]*` [^.]*phone app/, rel);
  }
});

test('an agent that follows the guidance leaves node work/check.mjs passing, before and after the answer', (t) => {
  useHome(t);
  const dir = tempDir(t);
  write(dir, {
    ...projectFiles(),
    'BACKLOG.md': table([['PL-001', 'Coach charts', 'Bug', 'Open'], ['PL-002', 'Streaks', 'Bug', 'Open']]),
    'work/PL-001/item.md': bug('PL-001', 'Coach charts'),
    'work/PL-002/item.md': bug('PL-002', 'Streaks'),
  });
  fs.mkdirSync(path.join(dir, 'src', 'core'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'work', 'check.mjs'), path.join(dir, 'work', 'check.mjs'));
  fs.copyFileSync(path.join(ROOT, 'src', 'core', 'backlog.js'), path.join(dir, 'src', 'core', 'backlog.js'));
  addProject(dir);
  const checker = () => spawnSync(process.execPath, [path.join(dir, 'work', 'check.mjs')], { encoding: 'utf8' });
  const passes = (when) => { const run = checker(); assert.equal(run.status, 0, `${when}: ${run.stdout}${run.stderr}`); };
  passes('before');

  // Edit 1: the shape from STEERING.md, its placeholders filled in.
  const shape = guide('guidance/STEERING.md').match(/`{3}\n([ \t]*# D-NN:[\s\S]*?)`{3}/)[1].replace(/^[ \t]+/gm, '');
  const filled = shape.replace('D-NN', 'D-01').replace(/<the question as a short title>/, 'Weekly or monthly first')
    .replace(/<enough context to decide>/, 'The coach opens charts once a week.').replace(/<label>/g, 'Weekly').replace(/<what it means and costs>/g, 'One screen.').replace(/<why>/, 'Smaller.');
  assert.doesNotMatch(filled, /[<>]/);
  write(dir, { 'work/PL-001/decisions/D-01.md': filled });
  // Edit 2: only that item's Status cell.
  const backlog = fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8');
  const row = backlog.split('\n').find((line) => line.startsWith('| [PL-001]'));
  write(dir, { 'BACKLOG.md': backlog.replace(row, row.replace(/\| Open \|$/, '| Needs decision |')) });
  passes('after the question is filed');

  // A person reads the decision and answers on the revision shown, with the commands the guidance names; the
  // status goes back on its own.
  const revision = /^revision ([0-9a-f]{64})$/m.exec(playout('answer', dir, 'PL-001', 'D-01').stdout)[1];
  const answered = playout('answer', dir, 'PL-001', 'D-01', 'A', '--note', 'weekly is enough', '--revision', revision);
  assert.equal(answered.status, 0, answered.stderr);
  assert.match(answered.stdout, /PL-001 D-01: Decided, option A\.\nPL-001 status: Needs decision to Open\./);
  assert.match(fs.readFileSync(path.join(dir, 'work/PL-001/decisions/D-01.md'), 'utf8'), /^Status: Decided$[\s\S]*^Choice: A\nDecided: \d{4}-\d{2}-\d{2}\nNote: weekly is enough\n/m);
  assert.equal(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8'), backlog, 'the backlog is back as it was');
  passes('after the answer');

  // The command reads the current revision, so a second answer is refused and the first one stands.
  const again = playout('answer', dir, 'PL-001', 'D-01', 'B');
  assert.equal(again.status, 1);
  assert.match(again.stderr, /answered already/);
});

// The unified format (Dec 5 2026): a Category column in priority order, header lines in item.md, finished rows last.
const catTable = (rows) => `# Playout backlog\n\n## How this works\n\n- Status is one of Queued, In progress, Needs decision, Done, Installed, Deployed.\n- Done, Installed and Deployed are finished.\n\n## Items\n\n| ID | Title | Category | Type | Status |\n| --- | --- | --- | --- | --- |\n${rows.map(([id, title, cat, status = 'Queued']) => `| [${id}](work/${id}/) | ${title} | ${cat} | Bug | ${status} |`).join('\n')}\n`;
const headed = (id, title, lines) => bug(id, title).replace('\n\nBug\n', `\n\nBug\n${lines}\n`);

test('a Category column passes with header lines, category order and finished rows last', (t) => {
  const result = check(t, {
    'BACKLOG.md': catTable([['PL-001', 'Wrong total', 'Serious bugs'], ['PL-002', 'Clipped button', 'UI/UX'], ['PL-003', 'Shipped', 'Minor bugs', 'Done']]),
    'work/PL-001/item.md': headed('PL-001', 'Wrong total', 'Category: Serious bugs\nBlocks: PL-002\nServes: Better tools\nChanges: flow totals'),
    'work/PL-002/item.md': headed('PL-002', 'Clipped button', 'Category: UI/UX\nParent: PL-001\nServes: Client 1\nChanges: Backlog/top bar'),
    'work/PL-003/item.md': headed('PL-003', 'Shipped', 'Category: Minor bugs\nServes: Better tools\nChanges: flow export'),
  });
  assert.ok(result.ok, result.out);
  assert.match(result.out, /OK: 3 items/);
});

test('with a Category column, order, header lines and finished rows are reported', (t) => {
  const result = check(t, {
    'BACKLOG.md': catTable([['PL-001', 'Shipped', 'Minor bugs', 'Done'], ['PL-002', 'Late', 'UI/UX'], ['PL-003', 'Too high', 'Serious bugs'], ['PL-004', 'Odd', 'Big bugs'], ['PL-005', 'Bare', 'New features']]),
    'work/PL-001/item.md': headed('PL-001', 'Shipped', 'Category: Minor bugs\nServes: Better tools\nChanges: flow export'),
    'work/PL-002/item.md': headed('PL-002', 'Late', 'Category: Moderate bugs\nBlocks: PL-009\nServes: Better tools\nChanges: Backlog'),
    'work/PL-003/item.md': headed('PL-003', 'Too high', 'Category: Serious bugs\nServes: Better tools\nChanges: flow totals'),
    'work/PL-004/item.md': headed('PL-004', 'Odd', 'Category: Big bugs\nServes: Better tools\nChanges: flow x'),
    'work/PL-005/item.md': bug('PL-005', 'Bare'),
  });
  assert.equal(result.ok, false, result.out);
  assert.match(result.out, /PL-002: listed below the finished row PL-001/);
  assert.match(result.out, /PL-003: Serious bugs is listed below UI\/UX/);
  assert.match(result.out, /PL-004: invalid category Big bugs/);
  assert.match(result.out, /PL-002: item\.md needs "Category: UI\/UX"/);
  assert.match(result.out, /PL-002: Changes is not <screen>\/<region> or flow <name>: Backlog/);
  assert.match(result.out, /PL-002: Blocks names PL-009/);
  assert.match(result.out, /PL-005: item\.md needs a "Serves: <goal>" line/);
});

test('header lines run in the order section 2 gives: Category, Parent, Blocks, Serves, Changes', (t) => {
  const result = check(t, {
    'BACKLOG.md': catTable([['PL-001', 'Swapped', 'Serious bugs'], ['PL-002', 'In order', 'UI/UX']]),
    'work/PL-001/item.md': headed('PL-001', 'Swapped', 'Category: Serious bugs\nServes: Better tools\nParent: PL-002\nChanges: flow totals'),
    'work/PL-002/item.md': headed('PL-002', 'In order', 'Category: UI/UX\nParent: PL-001\nBlocks: PL-001\nServes: Client 1\nChanges: Backlog/top bar'),
  });
  assert.equal(result.ok, false, result.out);
  assert.match(result.out, /PL-001: item\.md header lines must run in this order: Category, Parent, Blocks, Serves, Changes/);
  assert.doesNotMatch(result.out, /PL-002: item\.md header lines/);
});
