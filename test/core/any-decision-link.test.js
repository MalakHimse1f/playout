// PL-172: every feature decision can be linked to a backlog question, one added later through a capability too; a
// view given back stops saying it is Playout's; a close title is suggested, never linked on its own.
import assert from 'node:assert/strict';
import test from 'node:test';

import { askedAgain, decisionAuthority, markView, parseDecision, similarQuestion } from '../../src/core/backlog.js';
import { allDecisions, featureDecisions, linkedItems, waitsOnPerson } from '../../src/core/record.js';
import { decisionLinks, viewLetters } from '../../src/server/store.js';

const drafted = { id: 'share', title: 'What does sharing send?', options: [{ id: 'copy', name: 'Copy text' }] };
const added = { id: 'cap-workout-read', title: 'Workout read', options: [{ id: 'add', name: 'Add workout read' }, { id: 'keep', name: 'Keep the current behavior' }], link: { repo: 'app', item: 'SS-040', decision: 'D-05', authority: 'record', options: { A: 'add', B: 'keep', C: null } } };
const record = { id: 'trail', link: { repo: 'app', item: 'SS-040' }, stage: { decisions: { decisions: [drafted] } }, extra: { decisions: [added], options: {} }, choices: { 'cap-workout-read': { option: 'add', by: 'Lane', at: '2026-12-06' } } };

test('one list of a feature\'s decisions, drafted then added later, and every reader of a link goes through it', () => {
  assert.deepEqual(featureDecisions(record).map((d) => d.id), ['share', 'cap-workout-read']);
  assert.deepEqual(featureDecisions({ stage: {} }), [], 'a minimal record has none');
  assert.deepEqual(featureDecisions({ stage: { decisions: { decisions: [null, drafted] } }, extra: { decisions: 'x' } }).map((d) => d.id), ['share'], 'what is not a decision is left out');
  assert.deepEqual(allDecisions(record).map((d) => d.id), ['share', 'cap-workout-read']);
  // The link of the decision added later is read where the drafted ones are: the item it names, and who answers the file.
  assert.deepEqual(decisionLinks('trail', record).map((l) => [l.decision, l.file, l.authority, l.chosen]), [['cap-workout-read', 'D-05', 'record', true]]);
  const other = { ...record, link: undefined };
  assert.deepEqual(linkedItems(other), [{ repo: 'app', item: 'SS-040' }]);
  const backlogs = { app: { rows: [{ id: 'SS-040', decisions: [{ id: 'D-05', open: true }] }] } };
  assert.equal(waitsOnPerson(other, backlogs), false, 'a file the feature answers is Decide\'s own decision, not a wait on the person');
});

test('a question file is marked as Playout\'s view right above its Status line, and the mark comes off again with nothing else changed', () => {
  const open = '# D-05: Read workouts?\r\n\r\nStatus: Open\r\n\r\n## Question\r\nAuthority: record\r\n\r\n## Options\r\n- A: Yes\r\n\r\nRecommendation: none\r\n\r\n## Answer\r\n';
  const marked = markView(open, true);
  assert.equal(marked, open.replace('Status: Open', 'Authority: record\r\nStatus: Open'), 'its own line, its line endings');
  assert.equal(decisionAuthority({ ...parseDecision(marked, 'D-05.md'), text: marked }).authority, 'record');
  assert.equal(markView(marked, true), marked, 'marked once');
  assert.equal(markView(marked, false), open, 'only the mark above the sections goes; the same words in a section stay');
  assert.equal(markView(open, false), open);
  assert.equal(parseDecision(markView(open, false), 'D-05.md').outcome, 'open');
});

test('a letter a question file had before it became the view, mapping no option, is never given to one', () => {
  const options = [{ id: 'add' }, { id: 'keep' }, { id: 'later' }];
  assert.deepEqual(viewLetters({ A: 'add', B: null, C: 'keep' }, options), { A: 'add', B: null, C: 'keep', D: 'later' });
  assert.deepEqual(viewLetters({ A: 'add', B: 7 }, options), { A: 'add', B: 'keep', C: 'later' }, 'anything else is not a letter of the view');
});

test('a close title is suggested for the person to confirm; only the same question links on its own', () => {
  const files = [
    { id: 'D-05', title: 'Read workouts?', question: 'Should runs come from Health?' },
    { id: 'D-06', title: 'Weekly or monthly totals', question: 'Which period do totals cover?' },
  ];
  assert.equal(similarQuestion({ title: 'Workout read' }, files)?.id, 'D-05', 'the same words in another order and number');
  assert.equal(askedAgain({ title: 'Workout read' }, 'SS-040', files), null, 'never linked on its own');
  assert.equal(similarQuestion({ title: 'Monthly or weekly totals' }, files)?.id, 'D-06');
  assert.equal(askedAgain({ title: 'Monthly or weekly totals' }, 'SS-040', files), null);
  assert.equal(similarQuestion({ title: 'Totals' }, files), null, 'one word in common is not close');
  assert.equal(similarQuestion({ title: 'Share a report' }, files), null);
  assert.equal(similarQuestion({ title: 'Read workouts' }, [...files, { id: 'D-07', title: 'Read workouts again', question: '' }]), null, 'two as close: no suggestion');
});
