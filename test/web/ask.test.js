// Ask is crafted for the thing on screen: the questions it offers depend on what that thing is.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('../../src/web/js/ask.js', import.meta.url), 'utf8');

test('each kind of thing on screen gets its own questions, and the step or feature the general ones', async () => {
  const { questionsFor } = await import('../../src/web/js/assist/questions.js');
  const kinds = ['fact', 'decision', 'option', 'given', 'line', 'step'];
  const sets = kinds.map((kind) => questionsFor({ kind, ref: 'x', label: 'X' }, 'iPhone 17'));
  for (const [i, list] of sets.entries()) {
    assert.ok(list.length >= 2, `${kinds[i]} offers questions`);
    for (const q of list) assert.match(q, /\?$/, 'each is a question');
  }
  assert.equal(new Set(sets.map((l) => l[0])).size, kinds.length, 'no two kinds open on the same question');
  assert.ok(questionsFor({ kind: 'option' }, 'iPhone 17')[0].includes('iPhone 17'), 'names the device the slice ships to');
  assert.deepEqual(questionsFor({ kind: 'feature' }), questionsFor({ kind: 'step' }));
});

test('Ask is not a conversation: no reply box on an answer, and every answer is filed under what it was about', () => {
  assert.doesNotMatch(source, /'Reply'|'Follow up'|placeholder: 'Reply/);
  assert.match(source, /aboutKey\(e\.about/);
  assert.match(source, /agentPicker\(/, 'the agent can be switched beside the question');
  assert.doesNotMatch(source, /—/, 'no em dashes');
});
