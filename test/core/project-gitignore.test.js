// PL-143: Playout tells a .playout/.gitignore an earlier Playout wrote, unedited, from the one it offers now and from
// one a person wrote or edited, so only the first is offered the updated rules.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

import { EARLIER_PROJECT_GITIGNORES } from '../../src/core/project-gitignore-history.js';
import { PROJECT_GITIGNORE, olderLeavesMovedOut, projectGitignoreState } from '../../src/core/project-files.js';

const BEFORE_PL_085 = EARLIER_PROJECT_GITIGNORES.at(-2);

test('every .gitignore an earlier Playout wrote is older; the current one is current; anything else is a person\'s', () => {
  assert.equal(projectGitignoreState(PROJECT_GITIGNORE), 'current');
  for (const text of EARLIER_PROJECT_GITIGNORES) assert.equal(projectGitignoreState(text), 'older', text.split('\n').length);
  assert.equal(projectGitignoreState(null), 'none');
  assert.equal(projectGitignoreState(''), 'own');
  assert.equal(projectGitignoreState(`${BEFORE_PL_085}# mine\n/drafts/\n`), 'own', 'a line added by hand');
  assert.equal(projectGitignoreState(BEFORE_PL_085.replace('!/kits/\n', '')), 'own', 'a line removed by hand');
  assert.equal(projectGitignoreState(BEFORE_PL_085.trimEnd()), 'own', 'every byte counts, the last newline too');
});

test('line endings Git changed on checkout and a byte order mark are not an edit', () => {
  assert.equal(projectGitignoreState(`﻿${BEFORE_PL_085.replace(/\n/g, '\r\n')}`), 'older');
  assert.equal(projectGitignoreState(PROJECT_GITIGNORE.replace(/\n/g, '\r\n')), 'current');
});

test('the project from before PL-085 is among them: its rules leave reports/settled/ and updates/taken/ out', () => {
  assert.match(BEFORE_PL_085, /^\/reports\/\*$/m);
  assert.doesNotMatch(BEFORE_PL_085, /settled|taken/);
  assert.match(PROJECT_GITIGNORE, /^!\/reports\/settled\/\*\.md$/m);
  assert.equal(new Set(EARLIER_PROJECT_GITIGNORES).size, EARLIER_PROJECT_GITIGNORES.length);
  assert.ok(!EARLIER_PROJECT_GITIGNORES.includes(PROJECT_GITIGNORE));
});

test('only the texts from before PL-085 that ignore inside reports/ and updates/ leave answered reports and taken updates out', () => {
  // The first ones shared all of reports/ and updates/; PL-085's shares settled/ and taken/: their update says only that
  // the rules changed, and the Backlog step does not say moved files left Git.
  assert.deepEqual(EARLIER_PROJECT_GITIGNORES.map(olderLeavesMovedOut), [false, false, true, true, true, false]);
  assert.equal(olderLeavesMovedOut(BEFORE_PL_085.replace(/\n/g, '\r\n')), true);
  assert.equal(olderLeavesMovedOut(PROJECT_GITIGNORE), false);
});

test('changing the offered .gitignore keeps the text it had among the earlier ones', () => {
  // A project that accepted today's rules must be offered tomorrow's: when this fails, add the text PROJECT_GITIGNORE had
  // to the end of EARLIER_PROJECT_GITIGNORES (src/core/project-gitignore-history.js), then pin the new hash here.
  const hash = createHash('sha256').update(PROJECT_GITIGNORE).digest('hex');
  assert.equal(hash, 'cb4836644138c16d3549b17ca07de2f615d18d89eee0821831bb56b4a1c0369f', 'PROJECT_GITIGNORE changed: keep the text it had in src/core/project-gitignore-history.js');
});
