// Agent help proposes settings; it never widens what agents or Playout may do. The owner sets those by hand.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { loosens } from '../../src/server/assist.js';

const base = { name: 'App', repo: 'app', research: 'memory', checks: { build: 'swift build', test: 'swift test', allow: ['tools/lint.sh'] } };

test('a proposal that keeps or narrows permissions passes', () => {
  assert.deepEqual(loosens(base, { ...base, name: 'Habit tracker' }), []);
  assert.deepEqual(loosens(base, { ...base, checks: { build: 'swift build', test: 'swift test', allow: [] } }), []);
  assert.deepEqual(loosens(base, { ...base, research: 'memory' }), []);
  assert.deepEqual(loosens({ ...base, research: 'web' }, { ...base, research: 'memory' }), []);
  assert.deepEqual(loosens(base, { ...base, checks: { build: 'swift build', allow: ['tools/lint.sh'] } }), []);
});

test('turning on web search, adding or changing a command, or changing the code agents read is refused', () => {
  const said = (after) => loosens(base, after).map((p) => p.path);
  assert.deepEqual(said({ ...base, research: 'web' }), ['research']);
  assert.deepEqual(said({ ...base, checks: { ...base.checks, screens: 'tools/shots.sh' } }), ['checks.screens']);
  assert.deepEqual(said({ ...base, checks: { ...base.checks, test: 'swift test --parallel' } }), ['checks.test']);
  assert.deepEqual(said({ ...base, checks: { ...base.checks, allow: ['tools/lint.sh', 'rm'] } }), ['checks.allow']);
  assert.deepEqual(said({ ...base, repo: '..' }), ['repo']);
  assert.deepEqual(said({ ...base, checks: { ...base.checks, setup: 'npm ci' } }), ['checks.setup'], 'PL-092');
  assert.deepEqual(said({ ...base, checks: { ...base.checks, folders: { API: { setup: 'npm ci' } } } }), ['checks.folders.API.setup'], 'PL-092');
  for (const problem of loosens(base, { ...base, research: 'web', repo: '/' })) assert.match(problem.msg, /by hand/);
});
