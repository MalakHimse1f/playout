import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { renderSpec } from '../../src/core/render.js';
import { featureDir, localFeatureDir, readProject, readRecord, saveRecord } from '../../src/server/store.js';
import { call, finished, world } from './helpers.test.js';

const post = (server, url, body = {}) => call(server, 'POST', url, { body });

// PL-001: Find the facts in Decide runs Facts alone, and the exports follow the saved Facts.
test('Find the facts from Decide writes the exported record and spec again', async (t) => {
  const { server, base, dir, f } = await world(t, { ready: true });
  // Research is complete and Facts is missing: the exports still hold the facts from before.
  const { facts, ...rest } = readRecord(dir, f).stage;
  saveRecord(dir, { ...readRecord(dir, f), stage: rest });
  const specFile = path.join(featureDir(dir, f), 'out', 'spec.md');
  const copyFile = path.join(localFeatureDir(dir, f), 'out', 'record.json');
  fs.writeFileSync(specFile, 'stale');
  fs.writeFileSync(copyFile, '{}');

  const job = await finished(server, (await post(server, `${base}/run`, { stage: 'facts' })).json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.deepEqual(job.events.filter((e) => e.entry).map((e) => e.entry.stage), ['facts']);
  const saved = readRecord(dir, f);
  assert.ok(saved.stage.facts && saved.stage.research);
  assert.deepEqual(JSON.parse(fs.readFileSync(copyFile, 'utf8')).stage.facts, saved.stage.facts);
  assert.equal(fs.readFileSync(specFile, 'utf8'), renderSpec(saved, readProject(dir).settings));
});

test('a Facts retry runs Facts alone on the saved discovery results', async (t) => {
  const { server, base, dir, f, agent } = await world(t);
  const first = await finished(server, (await post(server, `${base}/run`, { from: 'ground', to: 'research' })).json.job.id);
  assert.equal(first.state, 'done', first.error);
  const { ground, research } = readRecord(dir, f).stage;
  const calls = agent.calls.length;

  const retry = await finished(server, (await post(server, `${base}/run`, { from: 'facts', to: 'facts' })).json.job.id);
  assert.equal(retry.state, 'done', retry.error);
  assert.deepEqual(retry.result.ran.map((r) => r.stage), ['facts']);
  assert.equal(agent.calls.length, calls + 1);
  const saved = readRecord(dir, f);
  assert.deepEqual([saved.stage.ground, saved.stage.research], [ground, research]);
  assert.ok(saved.stage.facts);
});
