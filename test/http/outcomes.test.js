// HTTP routes for Outcomes and per-feature target operations.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { projectId, startServer } from '../../src/server/http.js';
import { addProject, featureDir, writeJson } from '../../src/server/store.js';

const habitProject = JSON.parse(fs.readFileSync(new URL('../core/fixtures/habit-project.json', import.meta.url), 'utf8'));
const habitRecord = JSON.parse(fs.readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url), 'utf8'));

test('GET /api/projects/:p/outcomes and setTargets / requestTarget ops work end to end', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-outcomes-http-'));
  const prevHome = process.env.PLAYOUT_HOME;
  process.env.PLAYOUT_HOME = path.join(root, 'home');
  t.after(() => {
    if (prevHome === undefined) delete process.env.PLAYOUT_HOME;
    else process.env.PLAYOUT_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  });

  const dir = path.join(root, 'repo');
  fs.mkdirSync(dir, { recursive: true });
  addProject(dir, { name: habitProject.name, targets: habitProject.targets, kit: habitProject.kit });
  writeJson(path.join(dir, '.playout', 'playout.json'), habitProject);
  const fDir = featureDir(dir, habitRecord.id);
  fs.mkdirSync(fDir, { recursive: true });
  writeJson(path.join(fDir, 'record.json'), habitRecord);
  fs.writeFileSync(path.join(fDir, 'log.jsonl'), '');

  // git and gh answer from canned records: the test never reaches GitHub or a real repository (PL-028).
  const sourceCalls = [];
  const sourceCommand = async (cmd, args, cwd) => {
    sourceCalls.push(`${cmd} ${args[0]}`);
    if (cmd === 'git') return args[0] === 'rev-parse' ? cwd : '';
    if (args[0] === 'pr') return JSON.stringify([{ number: 5, title: 'Habit tracker', headRefName: `feature/${habitRecord.id}`, body: '', createdAt: '2026-12-01T09:00:00Z', mergedAt: '2026-12-01T15:00:00Z', url: 'https://github.com/o/r/pull/5' }]);
    if (args[0] === 'issue') return JSON.stringify([{ number: 6, title: 'Crash', body: `Slice ${habitRecord.id}`, labels: [{ name: 'bug' }, { name: 'wrong-decision' }] }]);
    return '';
  };
  const server = await startServer({ port: 0, deps: { print: () => {}, detectProviders: async () => [], sourceCommand } });
  t.after(() => server.close());

  const pid = projectId(dir);
  const req = async (method, urlPath, body) => {
    // A feature edit names the revision of record.json it was based on: here, the one on disk now.
    if (body && urlPath.endsWith('/op') && !('base' in body)) {
      const feature = await (await fetch(`${server.url}${urlPath.slice(0, -'/op'.length)}`)).json();
      body = { ...body, base: feature.revision };
    }
    const res = await fetch(`${server.url}${urlPath}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json() };
  };

  // Initial outcomes
  const o1 = await req('GET', `/api/projects/${pid}/outcomes`);
  assert.equal(o1.status, 200);
  assert.equal(o1.data.projectName, 'Habit tracker');
  assert.equal(o1.data.slices.length, 1);
  assert.equal(o1.data.chart.bars.length, 1);
  assert.equal(o1.data.chart.bars[0].handedOff, false);

  // Per-feature target toggle via op API
  const narrowed = await req('POST', `/api/projects/${pid}/features/${habitRecord.id}/op`, { op: 'setTargets', args: [['iphone']] });
  assert.equal(narrowed.status, 200);
  assert.deepEqual(narrowed.data.record.targets, ['iphone']);

  // Empty target list refused with 409
  const emptyRefused = await req('POST', `/api/projects/${pid}/features/${habitRecord.id}/op`, { op: 'setTargets', args: [[]] });
  assert.equal(emptyRefused.status, 409);

  // Request an unshipped target
  const asked = await req('POST', `/api/projects/${pid}/features/${habitRecord.id}/op`, { op: 'requestTarget', args: ['ipad'] });
  assert.equal(asked.status, 200);
  assert.equal(asked.data.record.targetRequests[0].target, 'ipad');

  // Hand off and verify Outcomes updates
  const handed = await req('POST', `/api/projects/${pid}/features/${habitRecord.id}/op`, { op: 'handOff', args: [] });
  assert.equal(handed.status, 200);
  const o2 = await req('GET', `/api/projects/${pid}/outcomes`);
  assert.equal(o2.data.tiles[0].value, '1');
  assert.equal(o2.data.chart.bars[0].handedOff, true);

  // Review wait, merged spend and bug causes agree with the (stubbed) source records.
  const shipped = o2.data.slices.find((r) => r.id === habitRecord.id);
  assert.equal(shipped.shipped, true);
  assert.equal(shipped.delivery.reviewWait.value, '6 h');
  assert.equal(shipped.delivery.reviewWait.url, 'https://github.com/o/r/pull/5');
  assert.equal(shipped.delivery.bugCauses.note, 'Wrong decision 1');
  assert.equal(o2.data.integrations.tracker, true);
  assert.deepEqual([...new Set(sourceCalls)], ['git rev-parse', 'git log', 'gh pr', 'gh issue']);
});
