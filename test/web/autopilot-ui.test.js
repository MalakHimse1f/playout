// PL-208: the autopilot's words and the concepts canvas without the DOM: a plain-language run pill, tabs that are
// links, and many screens in rows.
import assert from 'node:assert/strict';
import test from 'node:test';

import { stripWords } from '../../src/web/js/backlog/progress.js';
import { conceptIndex, rowColumns } from '../../src/web/js/concepts/model.js';

const job = (over) => ({ id: 'j', kind: 'autopilot', stage: 'draw', plan: ['autopilot', 'scout', 'draw'], state: 'running', line: 'WebFetch https://x', ...over });

test('the run pill says what autopilot does in plain words, not its stages', () => {
  const running = stripWords(job({ autopilot: { now: [{ label: 'Drawing concept 1: Ledger, Home first' }, { label: 'Drawing concept 2: Calendar, Home first' }] } }));
  assert.deepEqual(running, { title: 'Autopilot', what: '2 agents at work', agent: true, line: 'Drawing concept 2: Calendar, Home first' });
  assert.equal(stripWords(job({ stopping: true, autopilot: { now: [{ label: 'x' }] } })).line, 'Stopping', 'Stop is acknowledged at once');
  assert.deepEqual(stripWords(job({ state: 'stopped' })), { title: 'Autopilot stopped', what: '', agent: false, line: 'Earlier concepts kept.' });
  assert.equal(stripWords(job({ state: 'done' })).title, 'Autopilot finished');
  assert.equal(stripWords({ ...job({}), kind: 'concept-app', stage: 'app' }).title, 'Make a demo', 'a demo, not the app (PL-208)');
});

test('a concept tab opens from its link, and the first one otherwise', () => {
  const concepts = [{ n: 1 }, { n: 2 }, { n: 3 }];
  assert.equal(conceptIndex(concepts, '2'), 1);
  assert.equal(conceptIndex(concepts, null), 0);
  assert.equal(conceptIndex(concepts, '9'), 0);
});

test('up to six screens stand in one row; more go in even rows', () => {
  assert.deepEqual([1, 5, 6, 8, 10, 12, 14].map(rowColumns), [1, 5, 6, 4, 5, 6, 5]);
});
