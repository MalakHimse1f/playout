import assert from 'node:assert/strict';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { AGENT_TIME_UNIT, DUO_SIX_CONFIGS, SIZING_METHOD } from '../../src/core/sizing.js';
import { runBuild } from '../../src/server/build.js';
import { projectSizing } from '../../src/server/sizing.js';
import { openContext } from '../../src/server/stage.js';
import { readRecord, saveRecord } from '../../src/server/store.js';
import { call, world } from './helpers.test.js';

const doneReply = JSON.stringify({
  done: true,
  summary: 'Implemented.',
  files: ['src/app.swift'],
  checks: [{ cmd: 'echo ok', ok: true }],
  choices: [],
  questions: [],
});

test('hand-off freezes sizing estimate with counts and build runs record elapsed time, tokens (or unknown), model, and kind', async (t) => {
  const { server, p, f: featureId, base, dir } = await world(t, { ready: true });

  // Switch project to agent-time sizing with iPhone + 6 iPhone Duo configurations (7 total, 1 SwiftUI build).
  const projBefore = (await call(server, 'GET', `/api/projects/${p}`)).json;
  const nextSettings = {
    ...projBefore.settings,
    unit: AGENT_TIME_UNIT,
    targets: [
      { id: 'iphone', states: ['portrait'] },
      { id: 'duo', states: [...DUO_SIX_CONFIGS] },
    ],
    allowance: { n: 120, by: 'Lane', on: '2026-12-03', route: 'words', basis: 'Two hours of one agent for foldable coverage.' },
    checks: { build: 'echo ok', test: 'echo ok' },
  };
  const saved = await call(server, 'PUT', `/api/projects/${p}/files/playout.json`, { body: { text: JSON.stringify(nextSettings, null, 2) } });
  assert.equal(saved.status, 200, saved.text);

  // Enable both iPhone and iPhone Duo on the feature and ensure layout covers all 7 states for hand-off.
  const rec = readRecord(dir, featureId);
  rec.targets = ['iphone', 'duo'];
  for (const screen of rec.stage.layout.screens) {
    for (const state of DUO_SIX_CONFIGS) {
      if (!screen.states.some((s) => s.target === 'duo' && s.state === state)) {
        screen.states.push({ target: 'duo', state, same_as: 'iphone/portrait' });
      }
    }
  }
  saveRecord(dir, rec);

  // Hand off as product: freezes snapshot.sizing with method and counts.
  const hand = await call(server, 'POST', `${base}/op`, { body: { op: 'handOff', args: [] } });
  assert.equal(hand.status, 200, hand.text);
  const frozen = hand.json.record.handoff.snapshot.sizing;
  assert.equal(frozen.method, SIZING_METHOD);
  assert.equal(frozen.counts.builds, 1);
  assert.equal(frozen.counts.configurations, 7);
  assert.ok(frozen.counts.scenarios > 0);
  assert.ok(frozen.counts.screens > 0);
  assert.ok(frozen.minutes.n > 0);
  assert.ok(frozen.tokens.n > 0);

  // Changing project targets afterwards never shifts the frozen estimate.
  const drifted = { ...nextSettings, targets: [{ id: 'iphone', states: ['portrait'] }, { id: 'android-fold', states: ['closed', 'open'] }] };
  assert.equal(R.totals(hand.json.record, drifted).sizing.counts.configurations, 7);
  assert.equal(R.totals(hand.json.record, drifted).sizing.counts.builds, 1);

  // Accept hand-off so orders become buildable.
  const acc = await call(server, 'POST', `${base}/op`, { body: { op: 'accept', args: [] } });
  assert.equal(acc.status, 200, acc.text);

  // Run build with a fake runner: first call reports tokens, second call reports no tokens (must record 'unknown', never 0).
  let callIndex = 0;
  const fakeRunAgent = async ({ model, provider }) => {
    callIndex += 1;
    const usage = callIndex === 1
      ? { input: 20_000, cache_read: 400_000, cache_write: 50_000, output: 10_000, reasoning: 0, total: 480_000 }
      : { input: 0, cache_read: 0, cache_write: 0, output: 0, reasoning: 0, total: 0 };
    return {
      ok: true,
      text: doneReply,
      usage,
      cost_usd: callIndex === 1 ? 0.12 : null,
      provider: provider ?? 'claude',
      model: model ?? 'haiku',
      effort: 'medium',
    };
  };

  const ctx = openContext(dir, featureId, { deps: { runAgent: fakeRunAgent } });
  const planOrders = ctx.record.stage.plan.orders;
  assert.ok(planOrders.length >= 2, 'fixture has multiple work orders');
  // Mark one order explicitly as layout to verify behavior vs layout recording.
  planOrders[1].work_kind = 'layout';
  const built = await runBuild(ctx, { orders: [planOrders[0].id, planOrders[1].id], standIn: true });
  assert.equal(built.ok, true);
  assert.equal(built.built.length, 2);

  const after = (await call(server, 'GET', base)).json.record;
  const firstActual = after.orders[planOrders[0].id].actual;
  const secondActual = after.orders[planOrders[1].id].actual;
  assert.equal(firstActual.kind, 'behavior');
  assert.equal(firstActual.tokens, 480_000);
  assert.equal(firstActual.model, projBefore.settings.routing?.build?.model ?? projBefore.settings.routing?.default?.model ?? 'sonnet');
  assert.equal(firstActual.build, 'swiftui');
  assert.ok(Number.isFinite(firstActual.minutes) && firstActual.minutes >= 0);

  assert.equal(secondActual.kind, 'layout');
  assert.equal(secondActual.tokens, 'unknown');
  assert.notEqual(secondActual.tokens, 0);
  assert.equal(secondActual.cost_usd, undefined);

  // Project sizing API aggregates samples, calibration, and feature comparison.
  const sizingRes = await call(server, 'GET', `/api/projects/${p}/sizing`);
  assert.equal(sizingRes.status, 200);
  assert.equal(sizingRes.json.method, SIZING_METHOD);
  assert.equal(sizingRes.json.samples.length, 2);
  assert.equal(sizingRes.json.calibration.behavior.source, 'seed');
  assert.equal(sizingRes.json.calibration.behavior.sampleCount, 1);
  assert.equal(sizingRes.json.calibration.layout.sampleCount, 1);
  assert.equal(sizingRes.json.features.length, 1);
  assert.equal(sizingRes.json.features[0].tokensUnknown, true);

  // Safe query guard on GET /sizing
  const badRes = await call(server, 'GET', `/api/projects/${p}/sizing?path=/etc/passwd`);
  assert.equal(badRes.status, 400);

  // Direct server call matches API
  const direct = projectSizing(dir);
  assert.equal(direct.samples.length, 2);
});
