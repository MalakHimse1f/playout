// Reading existing planning material and proposing a structure from it (PL-056). Pure: no files are read here.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { appendRows, backlogSkeleton, blockedBy, itemKey, lightItem, lineDiff, planningKind, prefixFor, proposeAdoption, readPlanning, recoveryCommitNote, statusState, titleOf, undoneCommits, undoneKept } from '../../src/core/adopt.js';
import { isLightItem, parseBacklog } from '../../src/core/backlog.js';

const isSource = (name) => /\.(?:js|ts|swift|py)$/.test(name);

test('planning files are found by name and folder; tests, hidden folders and item folders are not read', () => {
  const kinds = Object.fromEntries(['README.md', 'ROADMAP.md', 'TODO', 'todo.txt', 'docs/vision.md', 'backlog/coach/quick.md', 'notes/todo.txt', 'src/app.js', 'api/sync.ts', 'test/fixtures/BACKLOG.md', 'work/PL-001/item.md', '.github/TODO.md', 'src/logo.png', 'src/web/README.md', 'CHANGELOG.md', 'package.json']
    .map((rel) => [rel, planningKind(rel, isSource)]));
  assert.deepEqual(kinds, {
    'README.md': 'planning', 'ROADMAP.md': 'planning', TODO: 'planning', 'todo.txt': 'planning', 'docs/vision.md': 'planning', 'backlog/coach/quick.md': 'planning', 'notes/todo.txt': 'planning',
    'src/app.js': 'source', 'api/sync.ts': 'source', 'test/fixtures/BACKLOG.md': null, 'work/PL-001/item.md': null, '.github/TODO.md': null, 'src/logo.png': null, 'src/web/README.md': 'planning', 'CHANGELOG.md': 'planning', 'package.json': null,
  });
});

test('a status in words is read only when it says one thing', () => {
  const states = Object.fromEntries(['Queued', 'Open', 'Idea', 'In progress', 'Building', 'Done', 'Installed', 'Needs decision', 'waiting on Lane', 'blocked by coach', 'Mock approved', 'built, not yet proved', 'not started', ''].map((w) => [w, statusState(w).state]));
  assert.deepEqual(states, {
    Queued: 'unstarted', Open: 'unstarted', Idea: 'unstarted', 'In progress': 'in-progress', Building: 'in-progress', Done: 'finished', Installed: 'finished', 'Needs decision': 'decision',
    'waiting on Lane': 'decision', 'blocked by coach': 'unclear', 'Mock approved': 'unclear', 'built, not yet proved': 'unclear', 'not started': 'unstarted', '': 'unclear',
  });
  assert.match(statusState('Mock approved').why, /"Mock approved" is not one Playout can read/);
});

test('checkboxes, lists under a heading that says their state, tables with a Status column, and TODO comments', () => {
  const roadmap = readPlanning('ROADMAP.md', '# Roadmap\n\n## Reminders\n\n- [ ] Add reminders\n  at a time the person picks\n- [x] Login\n- [~] Streak view\n\n## Sync v2\n\nWe may redo sync.\n\n## Widgets\n\nStatus: planned\n');
  assert.deepEqual(roadmap.items.map((i) => [i.title, i.state, i.line]), [
    ['Add reminders', 'unstarted', 5], ['Login', 'finished', 7], ['Streak view', 'in-progress', 8], ['Sync v2', 'unclear', 10], ['Widgets', 'unstarted', 14],
  ]);
  assert.equal(roadmap.items[0].detail, 'at a time the person picks');
  assert.equal(roadmap.items[3].why, 'No state found in its section.');

  const readme = readPlanning('README.md', '# Habits\n\nA habit tracker.\n\n## Open work\n\n- Dark mode\n- Export data\n\n## Done\n\n- Login\n\n## Known limits\n\n- Slow on old phones\n');
  assert.deepEqual(readme.items.map((i) => [i.title, i.state]), [['Dark mode', 'unstarted'], ['Export data', 'unstarted'], ['Login', 'finished']]);

  // A heading says a state only when the state words start or end it: "The backlog file" in a spec says nothing.
  const spec = readPlanning('docs/FORMAT.md', '# Format\n\n## 2. The backlog file\n\n- Required columns: ID, Title\n\n## What\'s next\n\n- Widgets\n\n## Next (priority order)\n\n1. Charts\n\n## Changes needed (not done)\n\n- Header reading\n');
  assert.deepEqual(spec.items.map((i) => [i.title, i.state]), [['Widgets', 'unstarted'], ['Charts', 'unstarted'], ['Header reading', 'unstarted']]);

  const ideas = readPlanning('docs/ideas.md', '| Feature | Status | Notes |\n|---|---|---|\n| Coach line | Idea | not built |\n| Library pages | Done | merged |\n| Duo layout | Building | part 3 |\n| Charts | Mock approved | |\n');
  assert.deepEqual(ideas.items.map((i) => [i.title, i.state]), [['Coach line', 'unstarted'], ['Library pages', 'finished'], ['Duo layout', 'in-progress'], ['Charts', 'unclear']]);

  const code = readPlanning('api/sync.ts', 'export function sync() {\n  // TODO: export data\n  const s = "// TODO not a comment";\n  /* FIXME(sam): retries forever */\n}\n', 'source');
  assert.deepEqual(code.items.map((i) => [i.title, i.state, i.line, i.type]), [['Export data', 'unstarted', 2, undefined], ['Retries forever', 'unstarted', 4, 'Bug']]);
});

test('material that does not fit is left alone with the reason', () => {
  assert.match(readPlanning('docs/vision.md', '# Vision\n\nWe help people keep habits.\n').leftAlone, /^No open work found/);
  assert.equal(readPlanning('backlog/ideas.md', 'Superseded by /BACKLOG.md for open work. This file is history.\n\n- [ ] Old idea\n').leftAlone, 'It says it is history. Kept as it is.');
  assert.match(readPlanning('backlog/archive/roadmap.md', '- [ ] Old\n').leftAlone, /archive/);
  assert.equal(readPlanning('src/app.js', 'const a = 1;\n', 'source').leftAlone, 'No TODO comment.');
});

test('an older backlog\'s item file is one item, its state from its Status line or its done/ folder', () => {
  const queued = readPlanning('backlog/coach/quick.md', '# Quick replies\nStatus: queued\nArea: Coach\n\n## Lane\'s words\n"Make replies short" (Dec 1)\n');
  assert.deepEqual(queued.items.map((i) => [i.title, i.state]), [['Quick replies', 'unstarted']]);
  assert.equal(readPlanning('backlog/coach/run.md', '# Worker speed\nStatus: running\n').items[0].state, 'in-progress');
  assert.equal(readPlanning('backlog/done/x.md', '# Old thing\nStatus: queued\n').items[0].state, 'finished');
});

test('titles become one line a backlog row takes', () => {
  assert.equal(titleOf('**Export** data | as CSV \u2014 for coaches.'), 'Export data / as CSV, for coaches');
  assert.equal(itemKey('Export data!'), itemKey('export   DATA'));
  assert.equal(prefixFor('Habits'), 'HA');
  assert.equal(prefixFor('Habit tracker'), 'HT');
});

const folder = (label, files, extra = {}) => ({ label, project: false, git: true, backlog: null, workIds: [], historyIds: [], ...extra, files: Object.entries(files).map(([rel, text]) => ({ rel, text, revision: `r-${rel}`, kind: planningKind(rel, isSource) })) });

test('two folders: one proposal with settings and one backlog, every file listed, duplicates once with all sources', () => {
  const app = folder('app', { 'ROADMAP.md': '# Roadmap\n\n## Next\n\n- [ ] Add reminders\n- [ ] Export data\n- [~] Streak view\n- [x] Login\n', 'README.md': '# Habits\n\n## Open work\n\n- Dark mode\n', 'docs/vision.md': '# Vision\n\nWhy.\n' });
  const api = folder('API', { 'api/sync.ts': '// TODO: export data\n', 'notes/todo.txt': '- Sync v2 maybe\n' });
  const plan = proposeAdoption({ name: 'Habits', primary: 'app', folders: [app, api], projectFiles: { 'playout.json': '{}\n', 'PROJECT.md': '# Habits\n' } });
  assert.deepEqual(plan.changes.map((c) => [c.id, c.kind, c.label, c.rel]), [['project', 'create', 'app', '.playout/'], ['backlog:app', 'create', 'app', 'BACKLOG.md']]);
  assert.ok(plan.changes.every((c) => c.kind === 'create'), 'nothing is moved or rewritten unless the plan needs it');
  assert.deepEqual(plan.files.map((f) => `${f.label}:${f.rel}`).sort(), ['API:api/sync.ts', 'API:notes/todo.txt', 'app:README.md', 'app:ROADMAP.md', 'app:docs/vision.md']);
  assert.match(plan.files.find((f) => f.rel === 'docs/vision.md').why, /^No open work found/);
  assert.deepEqual(plan.offered.map((o) => [o.title, o.sources.map((s) => `${s.label}:${s.rel}`)]), [
    ['Add reminders', ['app:ROADMAP.md']], ['Export data', ['app:ROADMAP.md', 'API:api/sync.ts']], ['Dark mode', ['app:README.md']], ['Sync v2 maybe', ['API:notes/todo.txt']],
  ]);
  assert.deepEqual(plan.excluded.map((e) => [e.title, e.reason]), [['Streak view', 'in-progress'], ['Login', 'finished']]);
  assert.equal(plan.backlogs[0].prefix, 'HA');
});

test('importing selected items adds light items and their rows; the new backlog passes the format', () => {
  const app = folder('app', { 'TODO.md': '- [ ] Add reminders\n- [ ] Export data\n- [ ] Dark mode\n' });
  const plan = proposeAdoption({ name: 'Habits', primary: 'app', folders: [app], selected: [itemKey('Add reminders'), itemKey('Dark mode')], declined: [] });
  const backlog = plan.changes.find((c) => c.id === 'backlog:app').text;
  const parsed = parseBacklog(backlog);
  assert.deepEqual(parsed.problems, []);
  assert.deepEqual(parsed.rows.map((r) => [r.id, r.title, r.type, r.status, r.role]), [['HA-001', 'Add reminders', 'Enhancement', 'Queued', 'waiting'], ['HA-002', 'Dark mode', 'Enhancement', 'Queued', 'waiting']]);
  const items = plan.changes.filter((c) => c.import);
  assert.deepEqual(items.map((c) => c.rel), ['work/HA-001/item.md', 'work/HA-002/item.md']);
  assert.ok(isLightItem(items[0].text), items[0].text);
  assert.match(items[0].text, /^# HA-001: Add reminders\n\nEnhancement\n\n## Source\n\nCopied from TODO\.md, line 1 in the folder "app"\. The source stays as it is\.\n\n## Desired behavior\n\nAdd reminders\.\n$/);
});

test('an existing shared backlog is left alone, its items are not offered again, and an import appends rows byte for byte', () => {
  const text = '# B\r\n\r\n## How this works\r\n\r\n- Status is one of Open, In progress, Needs decision.\r\n\r\n| ID | Title | Type | Status |\r\n| --- | --- | --- | --- |\r\n| [PL-007](work/PL-007/) | Dark mode | Bug | Open |\r\n\r\nAfter the table.\r\n';
  const app = folder('app', { 'BACKLOG.md': text, 'docs/BACKLOG.md': '## Not built\n\n- [ ] Dark mode\n- [ ] Widgets\n' }, { backlog: { text, revision: 'r-b' }, workIds: ['PL-007'], historyIds: ['PL-009'] });
  const plan = proposeAdoption({ name: 'Playout', primary: 'app', folders: [app], selected: [itemKey('Widgets')] });
  assert.deepEqual(plan.excluded.map((e) => [e.title, e.why]), [['Dark mode', 'Already in the backlog as PL-007.']]);
  const rows = plan.changes.find((c) => c.id === 'rows:app');
  assert.equal(rows.kind, 'rewrite');
  assert.equal(rows.base, 'r-b');
  assert.equal(rows.text, text.replace('| Open |\r\n', '| Open |\r\n| [PL-010](work/PL-010/) | Widgets | Enhancement | Open |\r\n'), 'the next ID skips one used before; the row takes CRLF and the waiting status Open');
  assert.deepEqual(lineDiff(rows.before, rows.text).filter((l) => l.op !== ' '), [{ op: '+', text: '| [PL-010](work/PL-010/) | Widgets | Enhancement | Open |' }]);
});

test('a BACKLOG.md of another shape is moved aside only as a change of its own, and the new backlog needs it', () => {
  const app = folder('app', { 'BACKLOG.md': '# Backlog\n\n- [ ] Dark mode\n' }, { backlog: { text: '# Backlog\n\n- [ ] Dark mode\n', revision: 'r-old' } });
  const plan = proposeAdoption({ name: 'Habits', primary: 'app', folders: [app] });
  const move = plan.changes.find((c) => c.kind === 'move');
  assert.deepEqual([move.rel, move.to, move.base], ['BACKLOG.md', 'BACKLOG.before-playout.md', 'r-old']);
  assert.deepEqual(plan.changes.find((c) => c.id === 'backlog:app').needs, ['move:app']);
  assert.deepEqual(plan.offered.map((o) => o.title), ['Dark mode']);
});

test('a backlog per repository: each folder gets its own, items go to the folder they came from', () => {
  const app = folder('app', { 'TODO.md': '- [ ] Add reminders\n' });
  const api = folder('API', { 'TODO.md': '- [ ] Rate limits\n' });
  const plan = proposeAdoption({ name: 'Habits', primary: 'app', placement: 'each', folders: [app, api], selected: [itemKey('Add reminders'), itemKey('Rate limits')] });
  assert.deepEqual(plan.changes.filter((c) => c.kind === 'create').map((c) => `${c.label}:${c.rel}`), ['app:.playout/', 'app:BACKLOG.md', 'API:BACKLOG.md', 'app:work/AP-001/item.md', 'API:work/AP-001/item.md']);
  assert.deepEqual(plan.backlogs.map((b) => [b.label, b.prefix]), [['app', 'AP'], ['API', 'AP']]);
  assert.match(plan.changes.find((c) => c.id === 'backlog:API').text, /\| \[AP-001\]\(work\/AP-001\/\) \| Rate limits \|/);
});

test('appendRows keeps a file with no last line ending and refuses one it cannot read', () => {
  const text = '| ID | Title | Type | Status |\n| --- | --- | --- | --- |\n| [A-001](work/A-001/) | One | Bug | Queued |';
  assert.equal(appendRows(text, [{ id: 'A-002', title: 'Two', type: 'Bug', status: 'Queued' }]), `${text}\n| [A-002](work/A-002/) | Two | Bug | Queued |`);
  assert.equal(appendRows('<<<<<<< HEAD\n', []), null);
  assert.equal(parseBacklog(appendRows(backlogSkeleton('X'), [{ id: 'XX-001', title: 'T', type: 'Bug', status: 'Queued' }])).rows.length, 1);
  assert.ok(isLightItem(lightItem('XX-001', { title: 'T', type: 'Bug', detail: '', sources: [{ label: 'a', rel: 'TODO', line: 1 }] })));
});

test('after Undo, a recovery commit is named with the Git commands that drop it; Playout runs none of them', () => {
  const sha = 'a'.repeat(40);
  const [note] = recoveryCommitNote([{ label: 'app', sha, files: ['.playout/playout.json', 'BACKLOG.md', 'work/HA-001/item.md', "notes/it's.md"] }, { label: 'API', sha: null, files: [] }]);
  assert.equal(note.label, 'app');
  assert.match(note.words, /^The recovery commit aaaaaaa in "app" is still in Git\. Git shows the adopted files as deleted or changed compared with it\./);
  assert.equal(note.latest, 'git reset HEAD~1');
  assert.equal(note.later, `git commit -m "Undo adopting into Playout" -- .playout/playout.json BACKLOG.md work/HA-001/item.md 'notes/it'\\''s.md'`);
  assert.deepEqual(recoveryCommitNote([]), []);
});

// Panel 1, items 2 and 3: a short roadmap is a list of sections, and a section's state wins over an open box.
test('a short roadmap with a Status line under each section is one item per section, not one item for the file', () => {
  const read = readPlanning('ROADMAP.md', '# Roadmap\n\n## Streak view\n\nStatus: in progress\n\n## Sync v2\n\nSome words.\n\n## Reminders\n\nStatus: not started\n');
  assert.deepEqual(read.items.map((i) => [i.title, i.state]), [['Streak view', 'in-progress'], ['Sync v2', 'unclear'], ['Reminders', 'unstarted']]);
  // An older backlog's item file still reads as one item: its Status line is not under a ## heading.
  assert.deepEqual(readPlanning('backlog/coach/quick.md', '# Quick replies\nStatus: queued\n\n## Notes\n\n- short\n').items.map((i) => [i.title, i.state]), [['Quick replies', 'unstarted']]);
});

test('an open box under a section that says In progress or Done is not offered: the conflict is unclear, with its reason', () => {
  const read = readPlanning('ROADMAP.md', '# Roadmap\n\n## In progress\n\n- [ ] Streak view\n\n## Done\n\n- [ ] Login\n- [x] Signup\n\n## Next\n\n- [ ] Reminders\n');
  assert.deepEqual(read.items.map((i) => [i.title, i.state]), [['Streak view', 'unclear'], ['Login', 'unclear'], ['Signup', 'finished'], ['Reminders', 'unstarted']]);
  assert.equal(read.items[0].why, 'Its box is open, but it is listed under "In progress".');
});

// Panel 1, item 7: an item from a BACKLOG.md that the plan moves aside names the file where its source will be.
test('an imported item from a backlog that is moved aside names the moved file as its source', () => {
  const app = folder('app', { 'BACKLOG.md': '# Backlog\n\n## Todo\n\n- Dark mode\n' }, { backlog: { text: '# Backlog\n\n## Todo\n\n- Dark mode\n', revision: 'r-b' } });
  const plan = proposeAdoption({ name: 'Habits', primary: 'app', folders: [app], selected: ['dark mode'] });
  assert.ok(plan.changes.some((c) => c.id === 'move:app'));
  const item = plan.changes.find((c) => c.id === 'item:dark mode');
  assert.match(item.text, /Copied from BACKLOG\.before-playout\.md \(moved there from BACKLOG\.md\), line 5 in the folder "app"\. The source stays as it is\./);
  assert.equal(plan.excluded.length, 0);
});

// Panel 1, item 6: Undo all reverses every round; the note names each recovery commit those rounds left.
test('after Undo over several rounds, every recovery commit they left is named, not only the last round\'s', () => {
  const at = '2026-12-04T10:00:00.000Z';
  const rounds = [
    { undone: '2026-12-04T09:00:00.000Z', commits: [{ label: 'app', sha: 'c'.repeat(40), files: ['x'] }] }, // an earlier Undo
    { undone: at, commits: [{ label: 'app', sha: 'a'.repeat(40), files: ['BACKLOG.md'] }] },
    { undone: at, commits: [] },
  ];
  assert.deepEqual(undoneCommits(rounds).map((c) => c.sha[0]), ['a']);
  assert.deepEqual(undoneCommits([...rounds.slice(0, 2), { commits: [] }]), [], 'nothing while the last round stands');
});

// Panel 2, item 2: a section's own Status line says its state as plainly as its heading does.
test('an open box under a section whose Status line says In progress, Done or Waiting is unclear, with the reason', () => {
  const read = readPlanning('ROADMAP.md', '# Roadmap\n\n## Streaks\n\nStatus: In progress\n\n- [ ] Streak view\n\n## Login\n\n- [ ] Sign in\n\nStatus: Done\n\n## Sync\n\nStatus: Waiting on the API\n\n- [ ] Sync v2\n\n## Reminders\n\nStatus: planned\n\n- [ ] Add reminders\n');
  assert.deepEqual(read.items.map((i) => [i.title, i.state]), [['Streak view', 'unclear'], ['Sign in', 'unclear'], ['Sync v2', 'unclear'], ['Add reminders', 'unstarted']]);
  assert.equal(read.items[0].why, 'Its box is open, but its section says "Status: In progress".');
});

// Panel 2, item 3: a mark Playout does not know is unclear, not unstarted.
test('a checkbox with a mark Playout does not read is unclear, and its title has no mark in it', () => {
  const read = readPlanning('TODO.md', '- [?] Maybe charts\n- [!] Urgent fix\n- [>] Moved on\n- [ ] Plain\n');
  assert.deepEqual(read.items.map((i) => [i.title, i.state]), [['Maybe charts', 'unclear'], ['Urgent fix', 'unclear'], ['Moved on', 'unclear'], ['Plain', 'unstarted']]);
  assert.equal(read.items[0].why, 'It is marked [?], which is not a state Playout reads.');
});

// Panel 2, item 4: what will not be made, and the action it waits on, said once.
test('an accepted change whose need is not accepted is named with the action it needs and the answer that stopped it', () => {
  const changes = [
    { id: 'project', kind: 'create', label: 'app', rel: '.playout/', decision: 'decline' },
    { id: 'tracking', kind: 'create', label: 'app', rel: '.playout/.gitignore', decision: 'accept', needs: ['project'] },
    { id: 'move:app', kind: 'move', label: 'app', rel: 'BACKLOG.md', to: 'BACKLOG.before-playout.md', decision: 'postpone' },
    { id: 'backlog:app', kind: 'create', label: 'app', rel: 'BACKLOG.md', decision: 'accept', needs: ['move:app'] },
    { id: 'item:a', kind: 'create', label: 'app', rel: 'work/HA-001/item.md', decision: 'accept', import: true, title: 'Add export', needs: ['backlog:app'] },
  ];
  assert.deepEqual(blockedBy(changes).map((b) => [b.id, b.why]), [
    ['tracking', 'Not made: it needs setting up .playout/, which you declined.'],
    ['backlog:app', 'Not made: it needs moving BACKLOG.md aside, which you postponed.'],
    ['item:a', 'Not imported: it needs moving BACKLOG.md aside, which you postponed.'],
  ]);
  const rows = [{ id: 'rows:app', kind: 'rewrite', label: 'app', rel: 'BACKLOG.md', decision: 'decline', import: true }, { id: 'item:b', kind: 'create', rel: 'work/HA-002/item.md', decision: 'accept', import: true, title: 'Add export', needs: ['rows:app'] }];
  assert.deepEqual(blockedBy(rows).map((b) => b.why), ['Not imported: it needs adding its row to BACKLOG.md, which you declined.']);
});

// Panel 2, item 5: a file the plan moves or rewrites is not also listed as left alone; a move and its replacement
// are shown together, each with its own answer, in words that agree.
test('a moved BACKLOG.md is not also left alone, and the new one says it takes the moved one\'s place', () => {
  const text = '# Backlog\n\n## Todo\n\n- Dark mode\n';
  const app = folder('app', { 'BACKLOG.md': text, 'README.md': '# App\n' }, { backlog: { text, revision: 'r-b' } });
  const plan = proposeAdoption({ name: 'Habits', primary: 'app', folders: [app] });
  assert.deepEqual(plan.files.map((f) => f.rel), ['README.md'], 'BACKLOG.md is a Moved row, not Left alone');
  const at = plan.changes.findIndex((c) => c.id === 'move:app');
  assert.equal(plan.changes[at + 1].id, 'backlog:app', 'the replacement comes right after the move');
  assert.match(plan.changes[at + 1].why, /in place of the one moved aside to BACKLOG\.before-playout\.md/);

  const shared = backlogSkeleton('Habits');
  const app2 = folder('app', { 'BACKLOG.md': shared, 'TODO.md': '- Widgets\n' }, { backlog: { text: shared, revision: 'r-s' } });
  const withRows = proposeAdoption({ name: 'Habits', primary: 'app', folders: [app2], selected: ['widgets'] });
  assert.ok(withRows.changes.some((c) => c.id === 'rows:app'));
  assert.ok(!withRows.files.some((f) => f.rel === 'BACKLOG.md'), 'a rewritten backlog is not also left alone');
});

// Panel 2, item 8: what Undo kept, and why, stays on the page.
test('after Undo, each file it kept is named once with why', () => {
  const at = '2026-12-04T10:00:00.000Z';
  const kept = [{ label: 'app', rel: '.playout/local.json', why: 'It changed since, so it was kept.' }];
  const rounds = [{ undone: at, kept, commits: [] }, { undone: at, kept, commits: [] }];
  assert.deepEqual(undoneKept(rounds), kept, 'Undo all stores one list on each round it reversed: named once');
  assert.deepEqual(undoneKept([{ commits: [] }]), []);
});
