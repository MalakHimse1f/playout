import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import test from 'node:test';

const core = new URL('../../src/core/', import.meta.url).href;
const kits = new URL('../../kits/', import.meta.url).href;
const hook = `export const resolve = (spec, context, next) => next(
  spec.startsWith('/core/') ? ${JSON.stringify(core)} + spec.slice(6)
    : spec.startsWith('/kits/') ? ${JSON.stringify(kits)} + spec.slice(6)
    : spec,
  context,
);`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);

if (!globalThis.document) globalThis.document = { addEventListener() {}, removeEventListener() {}, querySelector: () => null };
if (!globalThis.location) globalThis.location = { search: '', pathname: '/' };
if (!globalThis.HTMLElement) globalThis.HTMLElement = class {};
if (!globalThis.customElements) globalThis.customElements = { define() {} };
if (!globalThis.addEventListener) globalThis.addEventListener = () => {};
if (!globalThis.removeEventListener) globalThis.removeEventListener = () => {};

const { api, newRequestId, registerApi, unregisterApi } = await import('../../src/web/js/api.js');
const { derive, registerDeriveSelector, stagesBetween, unregisterDeriveSelector } = await import('../../src/web/js/state.js');
const { jumpForReadyCheck, registerReadyJump, unregisterReadyJump } = await import('../../src/web/js/frame.js');

const load = (name) => JSON.parse(readFileSync(new URL(`../core/fixtures/${name}.json`, import.meta.url)));

test('web api seam registers namespaced methods and forwards base/requestId on op and createFeature', async () => {
  const calls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const reqId = newRequestId('test');
    assert.match(reqId, /^test-[\w-]+$/);

    await api.op('p1', 'f1', 'choose', ['history', 'week'], { base: 'abc123', requestId: reqId });
    assert.deepEqual(calls.at(-1), {
      url: '/api/projects/p1/features/f1/op',
      method: 'POST',
      body: { op: 'choose', args: ['history', 'week'], base: 'abc123', requestId: reqId },
    });

    await api.createFeature('p1', { brief: 'Gap', size: 'fix', mode: 'single', origin: { feature: 'f1', version: 'v1', order: 'wo-1' }, requestId: 'gap-1' });
    assert.deepEqual(calls.at(-1).body, {
      brief: 'Gap', size: 'fix', mode: 'single', origin: { feature: 'f1', version: 'v1', order: 'wo-1' }, requestId: 'gap-1',
    });

    registerApi('profile', ({ get, P }) => ({ read: (p) => get(`${P(p)}/profile`) }));
    await api.profile.read('p1');
    assert.equal(calls.at(-1).url, '/api/projects/p1/profile');
    assert.throws(() => registerApi('op', () => ({})), /Cannot register/);
    unregisterApi('profile');
    assert.equal(api.profile, undefined);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('state.derive exposes Wave 1 selectors and supports registerDeriveSelector without editing state.js', () => {
  const record = load('legacy-v1-handoff');
  const project = load('habit-project');

  registerDeriveSelector('customTag', (rec) => `tag:${rec.id}`);
  try {
    const view = derive(record, project);
    assert.equal(view.customTag, 'tag:habit-tracker');
    assert.equal(view.briefMode, 'standard');
    assert.equal(view.factsReady.ok, true);
    assert.equal(view.factsConfirmed.ok, true);
    assert.equal(view.handoffSnapshot.legacy, true);
    assert.equal(view.fingerprint.length, 16);
    assert.match(view.specVersion, /^[a-f0-9]{8}$/);
    assert.deepEqual(view.effectiveSteps, project.playbook.steps);

    const systemOnly = structuredClone(record);
    systemOnly.handoff = null;
    systemOnly.stage.decisions.decisions = systemOnly.stage.decisions.decisions.filter((d) => d.kind === 'system');
    systemOnly.stage.decisions.settled = [];
    const skipProj = { ...project, playbook: { ...project.playbook, skipWhen: [{ step: 'layout', when: 'screenless' }] } };
    assert.ok(!stagesBetween(skipProj, 'ground', 'plan', systemOnly).includes('layout'));
  } finally {
    unregisterDeriveSelector('customTag');
  }

  let jumped = null;
  registerReadyJump('playbook-slot', (ctx) => { jumped = ctx; });
  try {
    assert.equal(jumpForReadyCheck('playbook-slot', { slot: 'event' }), true);
    assert.deepEqual(jumped, { slot: 'event' });
    assert.equal(jumpForReadyCheck('unknown-check', {}), false);
  } finally {
    unregisterReadyJump('playbook-slot');
  }
});
