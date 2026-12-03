// What the web app says, worked out from a record. The app imports core as '/core/…', as the server
// serves it; the hook below points those at src/core.

import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

const core = new URL('../../src/core/', import.meta.url).href;
const hook = `export const resolve = (spec, context, next) => next(spec.startsWith('/core/') ? ${JSON.stringify(core)} + spec.slice(6) : spec, context);`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);

const { planQuestions, viewCount } = await import('../../src/web/js/backlog/model.js');

test('the plan’s open questions are listed without their label, and nothing else from its notes', () => {
  const record = { stage: {
    decisions: { notes: ['Open question: asked while deciding'] },
    plan: { notes: ['The orders add up to 17 days.', 'Assumed one list.', 'Open question: Who can remove members?', 'open question - what if the name is taken?'] },
  } };
  assert.deepEqual(planQuestions(record), ['Who can remove members?', 'What if the name is taken?']);
  assert.deepEqual(planQuestions({ stage: {} }), []);
});

test('the Questions view counts the plan’s questions beside the orders that asked one', () => {
  const model = { items: [{ state: 'question' }, { state: 'ready' }], planQuestions: ['a', 'b'], slice2: [] };
  assert.equal(viewCount(model, 'questions'), 3);
  assert.equal(viewCount(model, 'all'), 2);
});
