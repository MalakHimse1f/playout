// PL-196: Refactor UI/UX over HTTP. Start a refactor in a project with code; without Mobbin access the run waits for the
// person's choice; continuing with web sources runs the research as one job whose live list goes out with it.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { refactorResearchPackage } from '../../src/server/refactor-research.js';
import { PNG, capturePlan, compared, conventions, examples, fakeCapture } from '../server/refactor-fakes.js';
import { VISITOR_ADDRESS, call, finished, join, world } from './helpers.test.js';

const post = (server, url, body = {}) => call(server, 'POST', url, { body });
const CODE = { 'web/app.js': 'export const onboarding = ["welcome", "signup"];\n' };

async function refactorWorld(t, { files = CODE, access, share = false } = {}) {
  const checks = [];
  const web = compared(['upload-1']);
  web.patterns[0].apps = ['Duolingo', 'Calm'];
  const capture = fakeCapture();
  const w = await world(t, {
    files, share,
    script: { capture: capturePlan, examples: examples('https://example.invalid'), conventions, compare: web },
    deps: {
      packages: [refactorResearchPackage],
      // A capture that takes a moment, so a second start meets the running job.
      captureApp: async (o) => { await new Promise((r) => setTimeout(r, 300)); return capture.captureApp(o); },
      checkMobbin: async () => { checks.push(1); return access ?? { library: 'mobbin', ok: false, outcome: 'unconfigured', message: 'Playout has no Mobbin connection on this computer.' }; },
      fetch: async () => new Response('no', { status: 404 }),
      mobbin: { readSecret: async () => null },
    },
  });
  return { ...w, checks, capture };
}

test('Refactor UI/UX makes a feature; without Mobbin access research waits for the choice, then runs on web sources', async (t) => {
  const { server, p, checks } = await refactorWorld(t);
  const made = await post(server, `/api/projects/${p}/refactors`, { about: 'onboarding', bothers: 'People drop off at sign up', library: 'mobbin' });
  assert.equal(made.status, 200, made.text);
  assert.equal(made.json.record.title, 'Refactor onboarding');
  assert.match(made.json.record.brief.text, /What bothers me: People drop off at sign up/);
  assert.equal(made.json.refactor.state, 'new');
  const base = `/api/projects/${p}/features/${made.json.record.id}`;

  const early = await post(server, `${base}/refactor/start`);
  assert.equal(early.status, 400, 'no screens and no app address yet');
  assert.match(early.json.error, /upload screenshots/);
  const notImage = await post(server, `${base}/refactor/uploads`, { name: 'x.png', data: Buffer.from('<svg/>').toString('base64') });
  assert.equal(notImage.status, 400);
  const up = await post(server, `${base}/refactor/uploads`, { name: 'Welcome.png', data: PNG.toString('base64') });
  assert.equal(up.status, 200, up.text);
  assert.deepEqual(up.json.refactor.uploads, [{ id: 'upload-1', title: 'Welcome', file: 'yours-upload-1.png' }]);

  const waiting = await post(server, `${base}/refactor/start`);
  assert.equal(waiting.status, 200, waiting.text);
  assert.equal(waiting.json.job, undefined, 'research does not start until the person chooses');
  assert.equal(waiting.json.refactor.state, 'waiting');
  assert.deepEqual([waiting.json.refactor.access.ok, waiting.json.refactor.access.outcome], [false, 'unconfigured']);
  assert.equal((await call(server, 'GET', base)).json.jobs.length, 0);

  const again = await post(server, `${base}/refactor/start`, { choice: 'recheck' });
  assert.equal(again.json.refactor.state, 'waiting');
  assert.equal(checks.length, 2, 'Recheck checks access again');

  const started = await post(server, `${base}/refactor/start`, { choice: 'web' });
  assert.equal(started.status, 200, started.text);
  assert.equal(checks.length, 2, 'continuing with web sources does not check Mobbin');
  assert.deepEqual([started.json.job.kind, started.json.job.stage], ['refactor', 'refactor']);
  const job = await finished(server, started.json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.ok(job.events.some((e) => e.refactor?.now?.[0]?.label === 'Capturing your onboarding screens'), 'the live list goes out with the job');

  const { refactor } = (await call(server, 'GET', `${base}/refactor/run`)).json;
  assert.equal(refactor.state, 'done');
  assert.equal(refactor.choice, 'web');
  assert.deepEqual(refactor.counts, { screens: 1, apps: 3, images: 0, patterns: 1, breaks: 1 });
  const f = made.json.record.id;
  const board = await call(server, 'GET', `/files/${p}/${f}/refactor/board.json`);
  assert.equal(board.status, 200);
  assert.deepEqual(JSON.parse(board.text).groups.map((g) => g.title), ['Yours', 'Duolingo', 'Calm', 'Fabulous']);
  const research = await call(server, 'GET', `/files/${p}/${f}/refactor/research.md`);
  assert.match(research.text, /## Where yours breaks convention/);
});

test('with Mobbin connected the research starts at once', async (t) => {
  const { server, p } = await refactorWorld(t, { access: { library: 'mobbin', ok: true, outcome: 'connected', message: 'ok' } });
  const made = await post(server, `/api/projects/${p}/refactors`, { about: 'onboarding', library: 'mobbin', app: 'http://localhost:5173/' });
  const base = `/api/projects/${p}/features/${made.json.record.id}`;
  const started = await post(server, `${base}/refactor/start`);
  assert.equal(started.status, 200, started.text);
  assert.ok(started.json.job, 'connected: no choice to wait for');
  const busy = await post(server, `${base}/refactor/start`);
  assert.equal(busy.status, 409);
  await finished(server, started.json.job.id);
});

test('Refactor UI/UX needs a project with code, a feature name and a known library', async (t) => {
  const { server, p } = await refactorWorld(t, { files: {} });
  const refused = await post(server, `/api/projects/${p}/refactors`, { about: 'onboarding', library: 'mobbin' });
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /project with code/);
  const coded = await refactorWorld(t);
  assert.equal((await post(coded.server, `/api/projects/${coded.p}/refactors`, { about: ' ', library: 'web' })).status, 400);
  assert.equal((await post(coded.server, `/api/projects/${coded.p}/refactors`, { about: 'onboarding', library: 'dribbble' })).status, 400);
  assert.equal((await post(coded.server, `/api/projects/${coded.p}/refactors`, { about: 'onboarding', library: 'web', app: 'file:///etc' })).status, 400);
});

test('uploads and research refuse a refactor folder that is a link out of the feature', async (t) => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { refactorFolder } = await import('../../src/server/refactor-run.js');
  const { server, p, dir } = await refactorWorld(t);
  const made = await post(server, `/api/projects/${p}/refactors`, { about: 'onboarding', library: 'web' });
  const f = made.json.record.id;
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  const folder = refactorFolder(dir, f);
  fs.cpSync(folder, outside, { recursive: true });
  fs.rmSync(folder, { recursive: true, force: true });
  fs.symlinkSync(outside, folder, 'junction');
  const before = fs.readdirSync(outside).sort();
  const up = await post(server, `/api/projects/${p}/features/${f}/refactor/uploads`, { name: 'Welcome.png', data: PNG.toString('base64') });
  assert.equal(up.status, 409, up.text);
  assert.match(up.json.error, /link/);
  const started = await post(server, `/api/projects/${p}/features/${f}/refactor/start`, { choice: 'web' });
  assert.equal(started.status, 409, started.text);
  assert.deepEqual(fs.readdirSync(outside).sort(), before, 'nothing was written outside');
});

test('a visitor cannot start or change a refactor', async (t) => {
  const { server, p } = await refactorWorld(t, { share: true });
  const made = await post(server, `/api/projects/${p}/refactors`, { about: 'onboarding', library: 'web' });
  const base = `/api/projects/${p}/features/${made.json.record.id}/refactor`;
  const cookie = await join(server);
  for (const [url, body] of [[`/api/projects/${p}/refactors`, { about: 'x', library: 'web' }], [`${base}/uploads`, { name: 'a.png', data: PNG.toString('base64') }], [`${base}/start`, { choice: 'web' }]]) {
    const r = await call(server, 'POST', url, { body, remote: VISITOR_ADDRESS, cookie });
    assert.equal(r.status, 403, `${url}: ${r.text}`);
  }
  assert.equal((await call(server, 'GET', `${base}/run`, { remote: VISITOR_ADDRESS, cookie })).status, 200, 'a visitor may watch');
});
