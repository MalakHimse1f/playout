// PL-112: a change is held only while an input method composes a word, so the note says it shows when the word is finished.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('the held-change note for composing talks about finishing the word', () => {
  const src = readFileSync(new URL('../../src/web/js/live.js', import.meta.url), 'utf8');
  assert.match(src, /typing: 'New changes show when you finish the word\.'/);
  assert.doesNotMatch(src, /leave this field/);
});
