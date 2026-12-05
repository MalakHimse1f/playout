// The repository format's backlog half (docs/REPOSITORY-FORMAT.md sections 2 to 4): read by header, patched byte for byte.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  BacklogRefused, answerDecision, askedAgain, declarationsOf, hasConflictMarkers, inlineQuestions, letterMap, nextDecision, nextId, openDecisions, parseBacklog, parseDecision, patchStatus, statusRole,
} from '../../src/core/backlog.js';
import { PROJECT_GITIGNORE, classifyProjectFile, isTrackedProjectFile } from '../../src/core/project-files.js';

const SHARED = [
  '# Backlog',
  '',
  '## How this works',
  '',
  '- Status is one of Queued, In progress, Needs decision, Done, Installed, Deployed.',
  '- Done, Installed and Deployed are finished.',
  '- Custom answers: Choice Other with Own answer.',
  '',
  '| ID | Title | Type | Area | Owner | Status |',
  '| --- | --- | --- | --- | --- | --- |',
  '| [SS-040](work/SS-040/)  | Coach charts | Enhancement | Coach | lane | Needs decision |',
  '| [SS-042](work/SS-042/) | Streak badge | Bug |  | sam | Queued |',
  '',
  'Notes for people.',
  '',
].join('\n');

const LEGACY = '# Playout backlog\n\n## Items\n\n| ID | Title | Type | Status |\n| --- | --- | --- | --- |\n| [PL-001](work/PL-001/) | One | Bug | Open |\n| [PL-002](work/PL-002/) | Two | Bug | Shipped somewhere |\n';

const decision = (answer = '') => `# D-01: Which chart\n\nStatus: ${answer ? 'Decided' : 'Open'}\n\n## Question\nWhich chart do coaches see first?\n\n## Options\n- A: Weekly. Shows the week.\n- B: Monthly without a period\n\nRecommendation: A. Coaches plan by week.\n\n## Answer\n${answer}`;

test('a backlog is read by its header: optional Area and unknown columns are kept, roles come from the declaration', () => {
  const read = parseBacklog(SHARED);
  assert.deepEqual(read.columns, ['ID', 'Title', 'Type', 'Area', 'Owner', 'Status']);
  assert.deepEqual(read.problems, []);
  assert.deepEqual(read.rows.map((r) => [r.id, r.title, r.area, r.extra.Owner, r.status, r.role]), [
    ['SS-040', 'Coach charts', 'Coach', 'lane', 'Needs decision', 'needs-decision'],
    ['SS-042', 'Streak badge', '', 'sam', 'Queued', 'waiting'],
  ]);
  assert.deepEqual(read.declarations, { statuses: ['Queued', 'In progress', 'Needs decision', 'Done', 'Installed', 'Deployed'], finished: ['Done', 'Installed', 'Deployed'], customAnswers: true });
  assert.equal(statusRole(read.vocabulary, 'Deployed'), 'finished');
  assert.equal(statusRole(read.vocabulary, 'Open'), null, 'a declared backlog has no Open');
});

test('with no declaration, legacy Open reads as Queued, an unknown label is shown as written and never written', () => {
  const read = parseBacklog(LEGACY);
  assert.deepEqual(read.declarations, { statuses: null, finished: null, customAnswers: false });
  assert.deepEqual(read.rows.map((r) => [r.status, r.role]), [['Open', 'waiting'], ['Shipped somewhere', null]]);
  assert.equal(read.vocabulary.waiting, 'Open', 'a repository keeps its own labels until its owner migrates');
  assert.throws(() => patchStatus(LEGACY, 'PL-001', 'Open', 'Shipped somewhere'), BacklogRefused);
  const moved = patchStatus(LEGACY, 'PL-001', 'Open', 'In progress');
  assert.equal(moved, LEGACY.replace('| Bug | Open |', '| Bug | In progress |'));
  assert.equal(parseBacklog(moved).rows[1].status, 'Shipped somewhere', 'the row it did not mean to change is as it was');
});

test('a status patch changes one cell and keeps every other byte: BOM, CRLF, mixed endings, spacing, prose', () => {
  const mixed = `﻿${SHARED.replace(/\n/g, '\r\n')}`.replace('Notes for people.\r\n', 'Notes for people.\n');
  const next = patchStatus(mixed, 'SS-042', 'Queued', 'In progress');
  assert.equal(next, mixed.replace('| sam | Queued |', '| sam | In progress |'));
  assert.ok(next.startsWith('﻿'));
  assert.equal(next.length - mixed.length, 'In progress'.length - 'Queued'.length);
  const spaced = patchStatus(SHARED, 'SS-040', 'Needs decision', 'Queued');
  assert.ok(spaced.includes('| [SS-040](work/SS-040/)  | Coach charts |'), 'alignment spaces in other cells are kept');
});

test('a status write based on an older value is refused, and a row added meanwhile is kept', () => {
  const added = SHARED.replace('| Streak badge | Bug |  | sam | Queued |', '| Streak badge | Bug |  | sam | Queued |\n| [SS-043](work/SS-043/) | New | Bug |  | lane | Queued |');
  const next = patchStatus(added, 'SS-042', 'Queued', 'Done');
  assert.ok(next.includes('[SS-043](work/SS-043/)'));
  assert.throws(() => patchStatus(next, 'SS-042', 'Queued', 'In progress'), (error) => error.fields.reason === 'stale' && error.fields.current === 'Done');
  assert.throws(() => patchStatus(`${SHARED}<<<<<<< HEAD\n=======\n>>>>>>> theirs\n`, 'SS-042', 'Queued', 'Done'), (error) => error.fields.reason === 'conflict-markers');
  const twice = SHARED.replace('[SS-042](work/SS-042/)', '[SS-040](work/SS-040/)');
  // One ID on two rows makes the whole file read only (section 6), every row of it.
  assert.ok(parseBacklog(twice).readOnly);
  assert.ok(parseBacklog(twice).problems.includes('BACKLOG.md: SS-040 is listed twice'));
  assert.throws(() => patchStatus(twice, 'SS-040', 'Needs decision', 'Queued'), (error) => error.fields.reason === 'invalid');
});

test('a row with more cells than the header (a "|" in a title) makes the whole file read only', () => {
  const split = SHARED.replace('| Streak badge |', '| Streak | badge |');
  const parsed = parseBacklog(split);
  assert.ok(parsed.readOnly);
  assert.ok(parsed.problems.some((problem) => /SS-042/.test(problem) && /cells/.test(problem)), parsed.problems.join('; '));
  assert.throws(() => patchStatus(split, 'SS-040', 'Needs decision', 'Queued'), (error) => error.fields.reason === 'invalid');
});

test('next IDs and D-NN numbers count deleted ones and are never reused', () => {
  assert.equal(nextId('SS', 3, ['SS-040', 'SS-042']), 'SS-043', 'SS-041 stays unused');
  assert.equal(nextDecision(['D-01.md', 'D-03.md']), 'D-04');
});

test('own answers are stored and read back exactly: a lone B, several lines, a line that starts Decided:', () => {
  for (const own of ['B', 'Keep the numbers, but show the date they were made.\nB is not enough: we also want a link.', 'Line one\n\n  indented two\nDecided: 2020-01-01 is when we said so\nNote: not a note\n# not a title', 'Words with \u2014 a dash, é and 中文', 'B\r\n\r\nDecided: not yet', 'one\r\ntwo\nthree']) {
    const text = answerDecision(decision(), { choice: 'Other', own, date: '2026-12-04' }, { customAnswers: true });
    const read = parseDecision(text, 'D-01.md');
    assert.equal(read.outcome, 'own', own);
    assert.equal(read.answer.own, own, 'byte for byte');
    assert.equal(read.answer.choice, 'Other');
    assert.equal(read.answer.decided, '2026-12-04', 'the Decided: inside the words is not the date');
    assert.equal(read.answer.note, null);
    assert.equal(text.slice(0, text.indexOf('## Answer')), decision().slice(0, decision().indexOf('## Answer')).replace('Status: Open', 'Status: Decided'), 'only Status and the Answer body change');
  }
  const crlf = answerDecision(decision().replace(/\n/g, '\r\n'), { choice: 'Other', own: 'one\ntwo', date: '2026-12-04' }, { customAnswers: true });
  assert.equal(parseDecision(crlf, 'D-01.md').answer.own, 'one\ntwo', 'in a CRLF file too');
  assert.throws(() => answerDecision(decision(), { choice: 'Other', own: 'B\r\n', date: '2026-12-04' }, { customAnswers: true }), BacklogRefused, 'a last blank line is refused');
  assert.throws(() => answerDecision(decision(), { choice: 'Other', own: 'B', date: '2026-12-04' }), (e) => e.fields.reason === 'no-custom-answers', 'not written without the declaration');
  assert.throws(() => answerDecision(decision(), { choice: 'Other', own: '\nB', date: '2026-12-04' }, { customAnswers: true }), BacklogRefused);
  assert.throws(() => answerDecision(decision(), { choice: 'Other', own: 'B', note: 'x', date: '2026-12-04' }, { customAnswers: true }), BacklogRefused);
});

test('one rule for blank edges in own answers: a file whose words start or end with an empty line is read as written and shown, never trimmed', () => {
  const answered = (own) => decision(`\nChoice: Other\nOwn answer:\n${own}Decided: 2026-12-04\n`);
  for (const [own, words] of [['    Keep it.\n    \n', 'Keep it.\n'], ['    Keep it.\n      \n', 'Keep it.\n  '], ['\n    Keep it.\n', '\nKeep it.'], ['    \n    Keep it.\n', '\nKeep it.']]) {
    const read = parseDecision(answered(own), 'D-01.md', { customAnswers: true });
    assert.equal(read.answer.own, words, 'kept as written');
    assert.equal(read.outcome, 'invalid', JSON.stringify(own));
    assert.ok(read.problems.includes('the Own answer starts or ends with an empty line'), read.problems.join('; '));
  }
  // A blank line that is not indented, between the words and the next field, is layout.
  const layout = parseDecision(answered('    Keep it.\n\n'), 'D-01.md', { customAnswers: true });
  assert.equal(layout.outcome, 'own');
  assert.equal(layout.answer.own, 'Keep it.');
  assert.throws(() => answerDecision(decision(), { choice: 'Other', own: 'Keep it.\n  ', date: '2026-12-04' }, { customAnswers: true }), BacklogRefused, 'the writer refuses the same edge');
});

test('a letter answer with a note keeps any punctuation; an em dash only with custom answers (section 14, decision 3)', () => {
  const text = answerDecision(decision(), { choice: 'A', note: 'Update line must say how many entries changed.', date: '2026-12-04' });
  assert.match(text, /## Answer\n\nChoice: A\nDecided: 2026-12-04\nNote: Update line must say how many entries changed\.\n$/);
  assert.equal(parseDecision(text).outcome, 'option');
  assert.throws(() => answerDecision(decision(), { choice: 'A', note: 'one \u2014 two', date: '2026-12-04' }), (e) => e.fields.reason === 'em-dash' && /em dash/.test(e.message), 'refused with the reason without the Custom answers line');
  assert.equal(parseDecision(answerDecision(decision(), { choice: 'A', note: 'one \u2014 two', date: '2026-12-04' }, { customAnswers: true })).answer.note, 'one \u2014 two');
  assert.throws(() => answerDecision(decision(), { choice: 'C', date: '2026-12-04' }), BacklogRefused);
  assert.throws(() => answerDecision(text, { choice: 'B', date: '2026-12-05' }), (e) => e.fields.reason === 'decided', 'a second answer is refused');
});

test('an answer patch keeps CRLF, a BOM and sections after the Answer', () => {
  const crlf = `﻿${decision().replace(/\n/g, '\r\n')}\r\n## History\r\nKept.\r\n`;
  const text = answerDecision(crlf, { choice: 'B', date: '2026-12-04' });
  assert.ok(text.startsWith('﻿# D-01'));
  assert.ok(!/[^\r]\n/.test(text), 'every line still ends in CRLF');
  assert.ok(text.endsWith('## Answer\r\n\r\nChoice: B\r\nDecided: 2026-12-04\r\n\r\n## History\r\nKept.\r\n'));
});

test('real files differ in small ways and are read; unknown choices are shown, never mapped', () => {
  const variant = decision('\nChoice: A\nDecided: 2026-12-01\nReviewed-by: Lane\n').replace('Recommendation: A. Coaches plan by week.', 'Recommendation: A, coaches plan by week');
  const read = parseDecision(variant, 'D-01.md');
  assert.equal(read.outcome, 'option');
  assert.equal(read.recommendation, 'A');
  assert.deepEqual(read.answer.unknown, ['Reviewed-by: Lane']);
  assert.deepEqual(read.options.map((o) => o.text), ['Weekly. Shows the week.', 'Monthly without a period']);
  for (const choice of ['C', 'Weekly please']) {
    const odd = parseDecision(decision(`\nChoice: ${choice}\nDecided: 2026-12-01\n`));
    assert.equal(odd.outcome, 'unrecognized');
    assert.equal(odd.answer.choice, choice, 'with its exact text');
  }
  assert.equal(parseDecision(decision('\nChoice: A\n')).outcome, 'invalid', 'decided with no date is invalid, shown and not repaired');
  assert.equal(parseDecision(`${decision()}<<<<<<< HEAD\n=======\n>>>>>>> theirs\n`).outcome, 'invalid');
});

test('a declaration is the first sentence of its line, as ShapeShiftr2 writes it', () => {
  const text = '## How this works\n\n- Done is judged by a panel who check the finished work against the folder.\n- Status is one of Queued, In progress, Needs decision, Done, Installed, Deployed. Claude sets each one at the step it names and keeps it current:\n- Done, Installed and Deployed are finished. A finished item stays in the table until Lane archives it.\n';
  assert.deepEqual(declarationsOf(text), { statuses: ['Queued', 'In progress', 'Needs decision', 'Done', 'Installed', 'Deployed'], finished: ['Done', 'Installed', 'Deployed'], customAnswers: false });
});

test('declarations are read only from How this works', () => {
  assert.equal(declarationsOf('# B\n\n- Status is one of A, B.\n').statuses, null);
  assert.deepEqual(declarationsOf('## How this works\n\n- Status is one of Queued, Done.\n\n## Items\n- Status is one of X, Y.\n').statuses, ['Queued', 'Done']);
});

test('project files are classified by the table in section 5', () => {
  const cases = {
    'playout.json': 'canonical', 'settings-log.jsonl': 'canonical', 'features/a/record.json': 'canonical', 'features/a/log.jsonl': 'canonical',
    'features/a/out/spec.md': 'tracked-output', 'features/a/out/orders/o1.md': 'tracked-output', 'features/a/out/wires/home.png': 'tracked-output',
    'features/a/out/screens.json': 'tracked-output', 'features/a/out/builds.json': 'historical', 'features/a/out/record.json': 'historical',
    'features/a/out/prototype.previous.html': 'historical', 'features/a/out/prototype.html': 'regenerable', 'features/a/wires.key': 'regenerable',
    'local.json': 'local', 'requests.json': 'local', '.write.lock': 'local', 'features/a/replies/1.txt': 'local', 'features/a/shots/x.png': 'local',
    'features/a/record.json.12.1.tmp': 'local', 'playbook-invites.json': 'local', 'profile/interview-draft.json': 'local', 'something-new.json': 'local',
  };
  for (const [file, kind] of Object.entries(cases)) assert.equal(classifyProjectFile(file), kind, file);
  assert.equal(isTrackedProjectFile('features/a/out/brief.md'), true);
  assert.equal(isTrackedProjectFile('.settings-transaction.json'), false);
});

test('a malformed file is read only: never answered or patched, and never a TypeError', () => {
  const twoStatus = SHARED.replace('| Owner | Status |', '| Status | Status |').replace('| --- | --- | --- | --- | --- | --- |', '| --- | --- | --- | --- | --- | --- |');
  const parsed = parseBacklog(twoStatus);
  assert.equal(parsed.readOnly, true);
  assert.match(parsed.problems.join(), /Status is named twice/);
  assert.throws(() => patchStatus(twoStatus, 'SS-042', 'Queued', 'Done'), (e) => e instanceof BacklogRefused && e.fields.reason === 'invalid');
  const broken = {
    'a letter used twice': decision().replace('- B: Monthly', '- A: Monthly'),
    'no Question': decision().replace('## Question\nWhich chart do coaches see first?\n\n', ''),
    'no Options': decision().replace(/## Options[\s\S]*?(?=## Answer)/, ''),
    'no Answer': decision().replace('## Answer\n', ''),
    'out of order': decision().replace('## Question\nWhich chart do coaches see first?\n\n', '').replace('## Answer\n', '## Answer\n\n## Question\nWhich chart?\n'),
  };
  for (const [what, text] of Object.entries(broken)) {
    assert.equal(parseDecision(text, 'D-01.md').outcome, 'invalid', what);
    assert.throws(() => answerDecision(text, { choice: 'A', date: '2026-12-04' }), (e) => e instanceof BacklogRefused && e.fields.reason === 'invalid', what);
  }
});

test('a broken separator row, a link to another folder, a row with a "|" too many or a cell left out, two Status lines: read only', () => {
  const noSeparator = SHARED.replace('| --- | --- | --- | --- | --- | --- |\n', '');
  const otherFolder = SHARED.replace('[SS-042](work/SS-042/)', '[SS-042](work/SS-043/)');
  const plainId = SHARED.replace('[SS-042](work/SS-042/)', 'SS-042');
  const noTitle = SHARED.replace('| Streak badge |', '|  |');
  for (const [what, text] of Object.entries({ noSeparator, otherFolder, plainId, noTitle })) {
    assert.equal(parseBacklog(text).readOnly, true, what);
    assert.throws(() => patchStatus(text, 'SS-040', 'Needs decision', 'Queued'), (e) => e instanceof BacklogRefused && e.fields.reason === 'invalid', what);
  }
  // A "|" in a title shifts every cell after it: the Status write would land in another column.
  const extraBar = SHARED.replace('| Streak badge |', '| Streak | badge |');
  assert.throws(() => patchStatus(extraBar, 'SS-042', 'Queued', 'Done'), (e) => e instanceof BacklogRefused && e.fields.reason === 'invalid');
  const missing = SHARED.replace('| sam | Queued |', '| sam |');
  assert.throws(() => patchStatus(missing, 'SS-042', 'Queued', 'Done'), (e) => e instanceof BacklogRefused && e.fields.reason === 'invalid');
  assert.equal(patchStatus(SHARED, 'SS-042', 'Queued', 'Done'), SHARED.replace('| sam | Queued |', '| sam | Done |'));

  const twoStatus = decision().replace('Status: Open\n', 'Status: Open\nStatus: Decided\n');
  const read = parseDecision(twoStatus, 'D-01.md');
  assert.equal(read.outcome, 'invalid');
  assert.match(read.problems.join(), /two "Status:" lines/);
  assert.throws(() => answerDecision(twoStatus, { choice: 'A', date: '2026-12-04' }), (e) => e instanceof BacklogRefused);
  // Open, though malformed: the item still waits on it.
  assert.equal(openDecisions([parseDecision(decision().replace('- B: Monthly', '- A: Monthly'), 'D-01.md')]).length, 1);
});

test('with no declaration a status write keeps to the set the file uses, and Needs decision holds exactly while a question is open', () => {
  const table = (rows) => ['# Backlog', '', '| ID | Title | Type | Status |', '| --- | --- | --- | --- |', ...rows.map(([id, status]) => `| [${id}](work/${id}/) | T | Bug | ${status} |`), ''].join('\n');
  const openEra = table([['PL-001', 'Open'], ['PL-002', 'In progress']]);
  const shared = table([['SS-001', 'Queued'], ['SS-002', 'Done']]);
  const unknown = (e) => e instanceof BacklogRefused && e.fields.reason === 'unknown-status';
  assert.throws(() => patchStatus(openEra, 'PL-002', 'In progress', 'Done'), unknown, 'Done is not of the Open-era set');
  assert.throws(() => patchStatus(openEra, 'PL-002', 'In progress', 'Queued'), unknown);
  assert.match(patchStatus(openEra, 'PL-002', 'In progress', 'Open'), /PL-002\]\(work\/PL-002\/\) \| T \| Bug \| Open \|/);
  assert.throws(() => patchStatus(shared, 'SS-002', 'Done', 'Open'), unknown, 'Open is not of the shared six');
  assert.match(patchStatus(shared, 'SS-002', 'Done', 'Installed'), /\| Installed \|/);
  const mixed = table([['PL-001', 'Open'], ['SS-001', 'Queued']]);
  assert.throws(() => patchStatus(mixed, 'PL-001', 'Open', 'Done'), unknown, 'a file using both takes no more of either');
  // With no declaration the waiting status is Open only when no row is Queued.
  assert.equal(parseBacklog(mixed).vocabulary.waiting, 'Queued');
  assert.equal(parseBacklog(openEra).vocabulary.waiting, 'Open');
  assert.equal(parseBacklog(shared).vocabulary.waiting, 'Queued');
  assert.match(patchStatus(table([['PL-001', 'Needs decision'], ['PL-002', 'Open'], ['SS-001', 'Queued']]), 'PL-001', 'Needs decision', 'Queued'), /PL-001\]\(work\/PL-001\/\) \| T \| Bug \| Queued \|/);

  const noQuestion = (e) => e instanceof BacklogRefused && e.fields.reason === 'no-question' && /no open question/.test(e.message);
  const stillOpen = (e) => e instanceof BacklogRefused && e.fields.reason === 'open-question' && /has an open question/.test(e.message);
  assert.throws(() => patchStatus(shared, 'SS-001', 'Queued', 'Needs decision'), noQuestion);
  assert.match(patchStatus(shared, 'SS-001', 'Queued', 'Needs decision', { open: true }), /\| Needs decision \|/);
  const waiting = table([['SS-001', 'Needs decision'], ['SS-002', 'Done']]);
  for (const to of ['Queued', 'In progress', 'Done']) assert.throws(() => patchStatus(waiting, 'SS-001', 'Needs decision', to, { open: true }), stillOpen, to);
  assert.throws(() => patchStatus(shared, 'SS-001', 'Queued', 'In progress', { open: true }), stillOpen, 'no work starts while a question is open');
  assert.match(patchStatus(waiting, 'SS-001', 'Needs decision', 'Queued'), /SS-001\]\(work\/SS-001\/\) \| T \| Bug \| Queued \|/);
});

test('a Status line that says open in any spelling is an open question, malformed; an empty Question is malformed', () => {
  for (const line of ['Status: open', 'Status:Open', 'status: OPEN']) {
    const read = parseDecision(decision().replace('Status: Open', line), 'D-01.md');
    assert.equal(read.outcome, 'invalid', line);
    assert.equal(openDecisions([read]).length, 1, line);
    assert.throws(() => answerDecision(decision().replace('Status: Open', line), { choice: 'A', date: '2026-12-04' }), (e) => e instanceof BacklogRefused, line);
  }
  const empty = decision().replace('Which chart do coaches see first?\n', '');
  assert.equal(parseDecision(empty, 'D-01.md').outcome, 'invalid');
  assert.equal(openDecisions([parseDecision(empty, 'D-01.md')]).length, 1);
  assert.throws(() => answerDecision(empty, { choice: 'A', date: '2026-12-04' }), (e) => e instanceof BacklogRefused && e.fields.reason === 'invalid');
});

test('lines the format does not name in an Open answer are kept when it is answered', () => {
  const text = `${decision()}<!-- Lane answers this one -->\n`;
  assert.equal(parseDecision(text).outcome, 'open');
  const answered = answerDecision(text, { choice: 'B', date: '2026-12-04' });
  assert.match(answered, /## Answer\n\n<!-- Lane answers this one -->\n\nChoice: B\nDecided: 2026-12-04\n$/);
  assert.equal(parseDecision(answered).outcome, 'option');
  assert.equal(parseDecision(decision('Choice: A\n').replace('Status: Decided', 'Status: Open')).outcome, 'invalid', 'an Open file with a Choice line is not open');
});

test('older inline "Decision needed:" lines are open questions with no options', () => {
  assert.deepEqual(inlineQuestions('# PL-001: One\n\nBug\n\n## Desired behavior\n\nDecision needed: Weekly or monthly?\r\nMore.\n'), ['Weekly or monthly?']);
  assert.deepEqual(inlineQuestions(null), []);
});

test('the offered .gitignore tracks the order files and keeps anything else in orders/ local', () => {
  const lines = PROJECT_GITIGNORE.split('\n');
  const at = (line) => lines.indexOf(line);
  assert.ok(at('/features/*/out/orders/*') > at('!/features/*/out/orders/'));
  assert.ok(at('!/features/*/out/orders/*.md') > at('/features/*/out/orders/*'));
  assert.equal(classifyProjectFile('features/a/out/orders/snapshots/earlier.json'), 'historical');
});

test('reports and updates track their .md files only: anything else there stays local', () => {
  for (const top of ['reports', 'updates']) {
    assert.equal(classifyProjectFile(`${top}/2026-12-04-ss.md`), 'canonical');
    for (const other of [`${top}/raw.json`, `${top}/shots/home.png`, `${top}/nested/a.md`]) assert.equal(classifyProjectFile(other), 'local', other);
  }
  assert.equal(classifyProjectFile('reports/settled/a.md'), 'canonical', 'an answered report is kept');
  assert.equal(classifyProjectFile('updates/taken/a.md'), 'canonical', 'a taken update is kept');
  assert.equal(classifyProjectFile('reports/taken/a.md'), 'local');
  const lines = PROJECT_GITIGNORE.split('\n');
  for (const top of ['reports', 'updates']) {
    assert.ok(lines.indexOf(`/${top}/*`) > lines.indexOf(`!/${top}/`));
    assert.ok(lines.indexOf(`!/${top}/*.md`) > lines.indexOf(`/${top}/*`));
  }
  for (const kept of ['reports/settled', 'updates/taken']) {
    assert.ok(lines.indexOf(`!/${kept}/`) > lines.indexOf(`/${kept.split('/')[0]}/*`));
    assert.ok(lines.indexOf(`!/${kept}/*.md`) > lines.indexOf(`/${kept}/*`));
  }
});

test('a recommendation keeps its reason, in every spelling the contract accepts', () => {
  const decision = (line) => parseDecision(`# D-01: Pick\n\nStatus: Open\n\n## Question\nWhich?\n\n## Options\n- A: One\n- B: Two\n\n${line}\n\n## Answer\n`, 'D-01.md');
  for (const [line, letter, why] of [
    ['Recommendation: A. Coaches plan by week.', 'A', 'Coaches plan by week.'],
    ['Recommendation: B, it costs less', 'B', 'it costs less'],
    ['Recommendation: A', 'A', null],
    ['Recommendation: none', 'none', null],
  ]) {
    const { recommendation, recommendationWhy } = decision(line);
    assert.deepEqual([recommendation, recommendationWhy], [letter, why], line);
  }
});

test('PL-101: conflict markers are a <<<<<<< line outside a quoting fence and any later >>>>>>> line', () => {
  const fence = '`'.repeat(3);
  const hunk = '<<<<<<< HEAD\nA\n=======\nB\n>>>>>>> theirs\n';
  assert.equal(hasConflictMarkers(hunk), true);
  assert.equal(hasConflictMarkers('Notes\n=======\n'), false, 'a setext heading');
  assert.equal(hasConflictMarkers(`${fence}\n${hunk}${fence}\n`), false, 'quoted in a plain fence');
  assert.equal(hasConflictMarkers(`~~~text\n${hunk}~~~\n`), false, 'quoted in a text fence');
  assert.equal(hasConflictMarkers(`${fence}gherkin\nScenario: X\n${hunk}${fence}\n`), true, 'a conflict in the Definition of done');
  // A conflict that splits a fence: each side opens one, so the >>>>>>> line sits inside an unclosed fence.
  assert.equal(hasConflictMarkers(`<<<<<<< HEAD\n${fence}js\na\n=======\n${fence}ts\nb\n>>>>>>> theirs\n${fence}\n`), true);
  // Inline code is not a fence opener (CommonMark), so the markers after it are outside any fence.
  assert.equal(hasConflictMarkers(`${fence}x${fence} text\n${hunk}`), true);
  assert.equal(hasConflictMarkers('>>>>>>> theirs\n<<<<<<< HEAD\n'), false, 'out of order is not a conflict');
});

test('a drafted decision asks a D-NN again only by an explicit reference or the same words, and its letters map only one to one (PL-109)', () => {
  const files = [{ id: 'D-01', title: 'Weekly first', question: 'Show the weekly chart first?' }, { id: 'D-02', title: 'Show totals', question: 'Show totals?' }];
  const ask = (d) => askedAgain(d, 'SS-040', files)?.id ?? null;
  assert.equal(ask({ title: 'Weekly first?' }), 'D-01', 'case and punctuation aside');
  assert.equal(ask({ title: 'show the weekly CHART first' }), 'D-01', 'the question\'s words');
  assert.equal(ask({ title: 'Weekly first, maybe' }), null, 'close is not the same');
  assert.equal(ask({ title: 'Anything', why: 'SS-040 D-02 asks it.' }), 'D-02');
  assert.equal(ask({ title: 'Weekly first', reason: 'As D-02 says.' }), 'D-02', 'an explicit reference wins over the words');
  assert.equal(ask({ title: 'Weekly first', reason: 'As D-09 says.' }), null, 'a named file not open here: none, never the words instead');
  assert.equal(ask({ title: 'Weekly first', reason: 'D-01 or D-02.' }), null);
  assert.equal(ask({ title: 'Weekly first', reason: 'Unlike SS-041 D-02.' }), 'D-01', 'another item\'s file is no reference here');
  assert.equal(askedAgain({ title: 'Show totals' }, 'SS-040', [...files, { id: 'D-03', title: 'Show totals.', question: '' }]), null, 'two candidates are none');

  const options = [{ id: 'week', name: 'Weekly' }, { id: 'month', name: 'Monthly' }, { id: 'both', name: 'Both' }];
  assert.deepEqual(letterMap([{ letter: 'A', text: 'Weekly. One chart a week.' }, { letter: 'B', text: 'monthly' }, { letter: 'C', text: 'Neither' }], options), { A: 'week', B: 'month' });
  assert.deepEqual(letterMap([{ letter: 'A', text: 'Weekly' }, { letter: 'B', text: 'Weekly. Again.' }], options), {}, 'an option two letters name is mapped by neither');
});
