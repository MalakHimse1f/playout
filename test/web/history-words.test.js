import assert from 'node:assert/strict';
import test from 'node:test';

import { changeLabel, eventSummary } from '../../src/web/js/settings/history-words.js';

const ev = (changes, extra = {}) => ({ via: 'settings', changes, ...extra });

test('routing paths use plain stage names people recognize instead of raw keys', () => {
  assert.equal(changeLabel({ file: 'playout.json', path: '/routing/decisions' }), 'Decisions agent');
  assert.equal(changeLabel({ file: 'playout.json', path: '/routing/layout' }), 'Layout agent');
  assert.equal(changeLabel({ file: 'playout.json', path: '/routing/default' }), 'default agent');
  assert.equal(changeLabel({ file: 'playout.json', path: '/routing/setup' }), 'Help with a setting agent');
  assert.equal(changeLabel({ file: 'playout.json', path: '/routing/component-kit' }), 'Component kit agent');
  assert.equal(changeLabel({ file: 'playout.json', path: '/routing/fix' }), 'Fix after review agent');
  assert.equal(changeLabel({ file: 'playout.json', path: '/routing/layout/model' }), 'Layout model');
  assert.equal(changeLabel({ file: 'playout.json', path: '/routing/layout/effort' }), 'Layout effort');
  assert.equal(changeLabel({ file: 'playout.json', path: '/routing/build/mode' }), 'how build runs');
  assert.equal(changeLabel({ file: 'playout.json', path: '/routing/decisions/split' }), 'Decisions wireframe pass');
  assert.equal(changeLabel({ file: 'playout.json', path: '/routing/custom-stage' }), 'Custom stage agent');
  assert.doesNotMatch(changeLabel({ file: 'playout.json', path: '/routing/custom-stage/model' }), /routing\./);
});

test('history entry titles collapse multi-field routing edits on one stage and stay readable', () => {
  assert.equal(eventSummary(ev([
    { file: 'playout.json', path: '/routing/default/provider' },
    { file: 'playout.json', path: '/routing/default/model' },
    { file: 'playout.json', path: '/routing/default/effort' },
  ])), 'Changed default agent');

  assert.equal(eventSummary(ev([
    { file: 'playout.json', path: '/routing/layout' },
    { file: 'playout.json', path: '/routing/review' },
  ])), 'Changed Layout agent and Review agent');

  assert.equal(eventSummary(ev([
    { file: 'playout.json', path: '/routing/decisions/provider' },
    { file: 'playout.json', path: '/routing/decisions/model' },
    { file: 'playout.json', path: '/routing/decisions/split' },
  ])), 'Changed Decisions agent and Decisions wireframe pass');

  assert.equal(eventSummary(ev([
    { file: 'playout.json', path: '/routing/build/mode' },
  ])), 'Changed how build runs');
});

test('non-routing setting paths and allowance events read cleanly', () => {
  assert.equal(changeLabel({ file: 'playout.json', path: '/targets' }), 'platforms');
  assert.equal(changeLabel({ file: 'playout.json', path: '/kit' }), 'component kit');
  assert.equal(changeLabel({ file: 'playout.json', path: '/checks/screens' }), 'screenshot command');
  assert.equal(changeLabel({ file: 'playout.json', path: '/playbook/words/slice' }), 'word for a slice');
  assert.equal(eventSummary(ev([{ file: 'playout.json', path: '/allowance', before: { n: 6, unit: 'days' }, after: { n: 8, unit: 'days' } }])), 'Raised the allowance to 8 days');
  assert.equal(eventSummary(ev([{ file: 'playout.json', path: '/allowance', after: { n: 10, unit: 'days' } }], { via: 'default' })), 'Started with the default allowance');
});
