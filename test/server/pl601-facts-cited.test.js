// PL-601: a Facts answer that cites a file is checked against it, as ground's and settled lines are (PL-439). One the
// file does not say is kept as an assumption with the reason, until a person confirms an answer.
import assert from 'node:assert/strict';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { runPipeline } from '../../src/server/pipeline.js';
import { runStage } from '../../src/server/stage.js';
import { makeFeature, outputs } from './helpers.js';

const [who, platforms] = outputs.facts.facts;
const signIn = {
  id: 'sign-in', kind: 'audience', q: 'How do people sign in?', found: 'Accounts sign in with email', footing: 'stated', ref: 'PROJECT.md',
  answers: [{ id: 'email', label: 'With email', detail: 'A magic link.', needs_eng: false, effects: [] }],
  proposed: 'email', why: 'The project says so.',
};

test('a Facts answer its cited PROJECT.md never mentions is stored as an assumption with the reason', async (t) => {
  const facts = { facts: [who, platforms, signIn], notes: [] };
  const { ctx } = await makeFeature(t, { script: { facts } });
  await runStage(ctx, 'ground');
  const entry = await runStage(ctx, 'facts');
  assert.equal(entry.ok, true, entry.errors.join('; '));

  const stored = Object.fromEntries(ctx.record.stage.facts.facts.map((f) => [f.id, f]));
  assert.equal(stored['sign-in'].footing, 'assumed');
  assert.match(stored['sign-in'].unsupported, /^cited evidence: PROJECT\.md does not mention accounts sign email$/);
  assert.equal(stored.who.footing, 'stated', 'PROJECT.md says it is for one person, so it stays a fact');
  assert.equal(stored.who.unsupported, undefined);
  assert.equal(stored.platforms.footing, 'stated', 'playout.json names both targets');

  const listed = R.assumptions(ctx.record).filter((a) => a.kind === 'fact');
  assert.deepEqual(listed.map((a) => a.id), ['sign-in']);
  assert.equal(listed[0].text, 'How do people sign in? Accounts sign in with email (cited evidence: PROJECT.md does not mention accounts sign email)');
  const ready = R.readyCheck(ctx.record, ctx.project.settings).find((l) => l.id === 'assumptions');
  assert.match(ready.detail, /for engineering to confirm/);

  // An agent's assumed answer carries the reason; a person's confirmed answer takes the place of what was found.
  ctx.record = R.confirmFact(ctx.record, 'sign-in', 'email', { by: 'agent', seat: 'agent', at: '2026-12-08T10:00:00Z' }).record;
  const assumed = R.assumptions(ctx.record).filter((a) => a.kind === 'fact');
  assert.deepEqual(assumed.map((a) => a.text), ['How do people sign in? With email (cited evidence: PROJECT.md does not mention accounts sign email)']);
  ctx.record = R.confirmFact(ctx.record, 'sign-in', 'email', { by: 'Sam', seat: 'product', at: '2026-12-08T10:01:00Z' }).record;
  assert.deepEqual(R.assumptions(ctx.record).filter((a) => a.kind === 'fact'), []);
});

test('the stand-in of an unattended run is not a person: a Facts answer its file does not say stays an assumption', async (t) => {
  const facts = { facts: [who, platforms, signIn], notes: [] };
  const { ctx } = await makeFeature(t, { script: { facts } });
  const result = await runPipeline(ctx, { auto: true, to: 'facts' });
  assert.equal(result.ok, true, result.stopped?.why);

  const entry = ctx.record.facts['sign-in'];
  assert.deepEqual([entry?.by, entry?.state], ['auto', 'confirmed']);
  const listed = R.assumptions(ctx.record).filter((a) => a.kind === 'fact');
  assert.deepEqual(listed.map((a) => a.text), ['How do people sign in? With email (cited evidence: PROJECT.md does not mention accounts sign email)']);
});
