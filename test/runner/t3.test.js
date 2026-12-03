// The parts of T3 Code's harness layer Playout carries: the driver list, model manifest, version rating and semver.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { harnessCatalog, harnessCompatibility } from '../../src/server/runner/t3/catalog.js';
import { T3_DRIVERS, driverOf } from '../../src/server/runner/t3/drivers.js';
import { BUNDLED_MODEL_MANIFEST, effortOptions, resolveProviderCatalog, resolveProviderCompatibility } from '../../src/server/runner/t3/manifest.js';
import { satisfiesSemverRange } from '../../src/server/runner/t3/semver.js';

test('every built-in driver of T3 Code is listed, in its order, and says whether Playout can run it', () => {
  assert.deepEqual(T3_DRIVERS.map((d) => d.kind), ['codex', 'claudeAgent', 'cursor', 'fx', 'opencode', 'antigravity', 'kiro', 'pi', 'muse', 'acpRegistry']);
  for (const driver of T3_DRIVERS) {
    assert.equal(typeof driver.runs, 'boolean', driver.kind);
    if (!driver.runs) assert.match(driver.missing, /not ported to Playout yet\./, driver.kind);
  }
  assert.deepEqual(driverOf('kiro').acpArgs, ['acp', '--agent-engine=v3', '--auth-method=cli']);
  assert.equal(driverOf('claude').kind, 'claudeAgent');
});

test('semver ranges behave as in T3 Code', () => {
  assert.ok(satisfiesSemverRange('1.4.5', '>=1.4.5 <2'));
  assert.ok(!satisfiesSemverRange('2.0.0', '>=1.4.5 <2'));
  assert.ok(satisfiesSemverRange('v0.3.9', '^0.3'));
  assert.ok(!satisfiesSemverRange('0.4.0', '^0.3'));
  assert.ok(satisfiesSemverRange('1.4.1', '=1.4.5 || =1.4.1'));
  assert.ok(!satisfiesSemverRange('nightly', '>=0'));
});

test('the bundled manifest resolves a catalog per driver with defaults and effort levels', () => {
  for (const kind of Object.keys(BUNDLED_MODEL_MANIFEST.providers)) {
    const catalog = resolveProviderCatalog(BUNDLED_MODEL_MANIFEST, kind);
    assert.ok(catalog, kind);
    if (catalog.defaultChatModel) assert.ok(catalog.models.some((m) => m.slug === catalog.defaultChatModel), kind);
  }
  const claude = harnessCatalog('claude', { models: ['haiku'], efforts: ['low', 'high'] });
  assert.equal(claude.name, 'Claude');
  assert.ok(claude.models.includes('haiku'));
  assert.equal(claude.modelInfo.find((m) => m.slug === 'haiku').status, 'alias');
  assert.ok(claude.modelInfo.find((m) => m.isDefault));
  for (const model of claude.modelInfo) assert.ok(!model.efforts.some((e) => e.id === 'ultracode'), model.slug);
  assert.equal(effortOptions({ capabilities: null }), null);
  // A harness T3 Code has no catalog for still lists what its adapter takes.
  assert.deepEqual(harnessCatalog('my-agent', { models: ['m1'], efforts: [] }).models, ['m1']);
});

test('a version is rated the way T3 Code rates it, and a build it cannot read stays unknown', () => {
  const policies = [{ driver: 'codex', t3CodeRange: '>=0.1', ranges: [{ range: '>=0.170 <1', status: 'supported' }, { range: '<0.170', status: 'unsupported' }], recommendedVersion: '0.173.0' }];
  assert.equal(resolveProviderCompatibility(policies, 'codex', '0.173.0', '0.1.13').status, 'supported');
  const old = resolveProviderCompatibility(policies, 'codex', '0.120.0', '0.1.13');
  assert.equal(old.status, 'unsupported');
  assert.match(old.message, /Use 0\.173\.0\./);
  assert.equal(resolveProviderCompatibility(policies, 'codex', 'abc123', '0.1.13').status, 'unknown');
  assert.equal(resolveProviderCompatibility(policies, 'claudeAgent', '1.0.0', '0.1.13'), undefined);
  assert.equal(harnessCompatibility('nobody', '1.0.0'), null);
});
