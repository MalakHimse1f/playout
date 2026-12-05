import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { STALE_MESSAGE } from '../../src/server/http.js';
import { featureDir } from '../../src/server/store.js';
import { VISITOR_ADDRESS, call, finished, join, world } from './helpers.test.js';

const post = (server, url, body) => call(server, 'POST', url, { body });
const loadCoreFixture = (name) => JSON.parse(fs.readFileSync(new URL(`../core/fixtures/${name}.json`, import.meta.url), 'utf8'));

const remote = VISITOR_ADDRESS;

test('a blank line added to record.json by hand makes an edit read before it stale, and the file keeps the hand edit', async (t) => {
  const { server, base, dir, f } = await world(t, { ready: true });
  const initial = (await call(server, 'GET', base)).json;
  const decision = R.path(initial.record)[0];
  const option = decision.options.find((o) => o.id !== initial.record.choices[decision.id]?.option && !R.optionView(initial.record, decision, o).ruledOut).id;
  const file = path.join(featureDir(dir, f), 'record.json');
  fs.appendFileSync(file, '\n');
  const edited = fs.readFileSync(file, 'utf8');

  const stale = await post(server, `${base}/op`, { op: 'choose', args: [decision.id, option], base: initial.revision });
  assert.equal(stale.status, 409, stale.text);
  assert.equal(stale.json.error, STALE_MESSAGE);
  assert.equal(fs.readFileSync(file, 'utf8'), edited);
  // The choice chosen now comes back beside the one that was not saved, with the newer record and its revision.
  assert.equal(stale.json.reason, 'stale');
  assert.equal(stale.json.current.choice, initial.record.choices[decision.id]?.option ?? null);
  assert.equal(stale.json.draft.choice, option);
  assert.deepEqual(stale.json.draft.args, [decision.id, option]);
  assert.equal(stale.json.current.revision, (await call(server, 'GET', base)).json.revision);

  const latest = (await call(server, 'GET', base)).json;
  assert.notEqual(latest.revision, initial.revision);
  assert.equal(latest.fingerprint, initial.fingerprint, 'the content fingerprint cannot see the blank line');
  const saved = await post(server, `${base}/op`, { op: 'choose', args: [decision.id, option], base: latest.revision });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.json.revision, (await call(server, 'GET', base)).json.revision);
});

test('POST F/op enforces the observed base revision, the bytes of record.json (409), and replays committed requestId once', async (t) => {
  const { server, base } = await world(t, { ready: true });
  const initial = await call(server, 'GET', base);
  assert.equal(initial.status, 200);
  const baseFp = initial.json.revision;
  assert.match(baseFp, /^[0-9a-f]{64}$/);
  const decision = R.path(initial.json.record)[0];
  const currentOpt = initial.json.record.choices[decision.id]?.option;
  const altOpt = decision.options.find((o) => o.id !== currentOpt && !R.optionView(initial.json.record, decision, o).ruledOut).id;

  // The fingerprint of the content is no base: it cannot see a change of bytes.
  const byFingerprint = await post(server, `${base}/op`, { op: 'choose', args: [decision.id, altOpt], base: initial.json.fingerprint });
  assert.equal(byFingerprint.status, 409);

  // Stale base is rejected with 409 and exact message.
  const stale = await post(server, `${base}/op`, { op: 'choose', args: [decision.id, altOpt], base: '0000000000000000' });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.error, STALE_MESSAGE);

  // Invalid requestId is rejected with 400.
  const badReq = await post(server, `${base}/op`, { op: 'choose', args: [decision.id, altOpt], base: baseFp, requestId: 'bad id with spaces!' });
  assert.equal(badReq.status, 400);

  // Valid base + requestId commits once.
  const first = await post(server, `${base}/op`, { op: 'choose', args: [decision.id, altOpt], base: baseFp, requestId: 'choose-alt-1' });
  assert.equal(first.status, 200, first.text);
  assert.equal(first.json.record.choices[decision.id].option, altOpt);
  assert.equal(first.json.replayed, undefined);
  assert.notEqual(first.json.revision, baseFp);

  // Replaying the exact same requestId with the old base returns the committed response idempotently without 409.
  const replay = await post(server, `${base}/op`, { op: 'choose', args: [decision.id, altOpt], base: baseFp, requestId: 'choose-alt-1' });
  assert.equal(replay.status, 200);
  assert.equal(replay.json.replayed, true);
  assert.equal(replay.json.fingerprint, first.json.fingerprint);

  // Reusing the same requestId for a different payload is refused with 409.
  const misuse = await post(server, `${base}/op`, { op: 'choose', args: [decision.id, currentOpt], base: first.json.revision, requestId: 'choose-alt-1' });
  assert.equal(misuse.status, 409);

  // A new request using the old base gets 409.
  const staleAgain = await post(server, `${base}/op`, { op: 'choose', args: [decision.id, currentOpt], base: baseFp, requestId: 'choose-back-2' });
  assert.equal(staleAgain.status, 409);
  assert.equal(staleAgain.json.error, STALE_MESSAGE);
});

test('POST P/features supports single mode, origin, and idempotent requestId replay', async (t) => {
  const { server, p } = await world(t);
  const body = { brief: 'Handle revoked workout access.', title: 'Revoked access', size: 'fix', mode: 'single', origin: { feature: 'habit', version: 'abc123', order: 'wo-14' }, requestId: 'gap-wo-14-revoked' };
  const first = await post(server, `/api/projects/${p}/features`, body);
  assert.equal(first.status, 200, first.text);
  assert.equal(first.json.record.brief.mode, 'single');
  assert.deepEqual(first.json.record.brief.origin, body.origin);

  const second = await post(server, `/api/projects/${p}/features`, body);
  assert.equal(second.status, 200);
  assert.equal(second.json.replayed, true);
  assert.equal(second.json.record.id, first.json.record.id);

  const project = await call(server, 'GET', `/api/projects/${p}`);
  assert.equal(project.json.features.filter((f) => f.id === first.json.record.id).length, 1);
});

test('deferFact lets a visitor defer a fact to continue layout/plan while still holding hand-off', async (t) => {
  const { server, base } = await world(t, { share: true });
  await finished(server, (await post(server, `${base}/run`, { from: 'ground', to: 'facts', auto: true })).json.job.id);
  await finished(server, (await post(server, `${base}/run`, { stage: 'decisions' })).json.job.id);
  const currentRec = (await call(server, 'GET', base)).json.record;
  const deferrable = R.allFacts(currentRec).find((f) => R.eligibleFactAnswer(f));
  assert.ok(deferrable, 'fixture has an eligible fact');

  // Visitor in product seat defers a safe fact.
  const cookie = await join(server, { name: 'Pat', seat: 'product' });
  const deferred = await call(server, 'POST', `${base}/op`, { remote, cookie, body: { op: 'deferFact', args: [deferrable.id] } });
  assert.equal(deferred.status, 200, deferred.text);
  assert.equal(deferred.json.record.facts[deferrable.id].state, 'assumed');
  assert.equal(deferred.json.record.facts[deferrable.id].origin, 'deferred');

  // Choose every decision on slice 1 so layout can run even with an assumed fact.
  for (const d of R.path(deferred.json.record)) {
    const pick = await call(server, 'POST', `${base}/op`, { remote, cookie, body: { op: 'choose', args: [d.id, d.proposed] } });
    assert.equal(pick.status, 200, pick.text);
  }
  const layoutJob = await post(server, `${base}/run`, { stage: 'layout' });
  assert.equal(layoutJob.status, 200, layoutJob.text);
  assert.equal((await finished(server, layoutJob.json.job.id)).state, 'done');

  // Hand-off still fails because audience is assumed, not confirmed.
  const handed = await call(server, 'POST', `${base}/op`, { remote, cookie, body: { op: 'handOff', args: [] } });
  assert.equal(handed.status, 409);
  assert.match(handed.json.error, /Facts confirmed/);
});

test('registered Wave 2 route/op/validator seams enforce owner vs visitor seats, safe read projections, and masking', async (t) => {
  const mockPackage = {
    name: 'wave2-seam-check',
    routes: [
      {
        method: 'GET',
        path: '/api/projects/:p/profile',
        action: 'read',
        handler: ({ params }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          return { digest: 'prof-1', dir, note: `Read from ${dir}` };
        },
      },
      {
        method: 'GET',
        path: '/api/projects/:p/profile/download',
        action: 'read',
        handler: ({ params, res }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          helpers.sendDownload(res, 'profile.md', `# Profile\nLocated at ${dir}\n`, 'text/markdown');
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/profile/proposals',
        action: 'op',
        handler: ({ person, body }, helpers) => {
          if (body.kind === 'scan') helpers.requireOwner(person, 'Only the machine owner can scan the repository.');
          return { accepted: true, kind: body.kind, by: person.name };
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/profile/proposals/:id/apply',
        action: 'profile.apply',
        handler: ({ params }) => ({ applied: params.id }),
      },
      {
        method: 'GET',
        path: '/api/projects/:p/kits/by-kind/:kind/:id',
        action: 'read',
        priority: 'before',
        handler: ({ params }) => ({ kind: params.kind, id: params.id, matchedByKind: true }),
      },
      {
        method: 'POST',
        path: '/api/projects/:p/kits/by-kind/:kind/:id/review',
        action: 'kit.write',
        priority: 'before',
        handler: ({ params }) => ({ reviewed: `${params.kind}/${params.id}` }),
      },
      {
        method: 'GET',
        path: '/api/projects/:p/engineering/templates/:id',
        action: 'template.read',
        handler: ({ params }) => ({ templateId: params.id }),
      },
      {
        method: 'POST',
        path: '/api/projects/:p/unlisted-owner-action',
        action: 'unlisted.future',
        handler: () => ({ ok: true }),
      },
    ],
    operations: [
      {
        name: 'recordActual',
        args: ['string', 'string|null', 'number', 'string', 'string', 'string'],
        lead: 'engineering',
        needs: 'pricing.actual',
        requireBase: true,
        run: (record, [releaseId, orderId, amount, unit, shipDate, evidence], who) => ({
          record: { ...record, actuals: [...(record.actuals ?? []), { id: 'a1', releaseId, orderId, amount, unit, shipDate, evidence, by: who.by, seat: who.seat, at: who.at }] },
          log: { at: who.at, by: who.by, seat: who.seat, op: 'record-actual', args: { releaseId, amount } },
        }),
      },
    ],
    settingsValidators: [
      {
        id: 'block-forbidden-template',
        validate: (_dir, files, _person, { conflict }) => {
          for (const [name, text] of files) {
            if (name.startsWith('templates/') && String(text).includes('FORBIDDEN_BY_POLICY')) {
              throw conflict('Blocked by playbook policy validator.');
            }
          }
        },
      },
    ],
    kitProposers: [
      { kind: 'devices', propose: ({ body }) => ({ proposedKind: 'devices', said: body.said }) },
    ],
    kitCatalog: [
      { kind: 'surfaces', list: () => [{ id: 'ios-widgets', name: 'iOS Widgets' }] },
    ],
  };

  const { server, p, base, dir } = await world(t, { share: true, ready: true, deps: { packages: [mockPackage] } });
  const visitorCookie = await join(server, { name: 'Vera', seat: 'engineering' });

  // 1. Unauthenticated remote gets 401 on registered routes.
  assert.equal((await call(server, 'GET', `/api/projects/${p}/profile`, { remote })).status, 401);

  // 2. Visitor gets sanitized projection (machine folder path masked!) and masked download.
  const vProfile = await call(server, 'GET', `/api/projects/${p}/profile`, { remote, cookie: visitorCookie });
  assert.equal(vProfile.status, 200);
  assert.equal(vProfile.json.digest, 'prof-1');
  assert.ok(!vProfile.text.toLowerCase().includes(dir.toLowerCase()), 'visitor profile projection must mask machine paths');

  const vDownload = await call(server, 'GET', `/api/projects/${p}/profile/download`, { remote, cookie: visitorCookie });
  assert.equal(vDownload.status, 200);
  assert.ok(!vDownload.text.toLowerCase().includes(dir.toLowerCase()), 'visitor download must mask machine paths');

  // 3. New read routes reject filesystem path parameters and traversal values with 400 (both visitor and owner).
  for (const qs of ['?path=/etc/passwd', '?file=secret.md', '?dir=C:/Users', '?rev=../../etc/passwd', '?rev=a\\b']) {
    const resV = await call(server, 'GET', `/api/projects/${p}/profile${qs}`, { remote, cookie: visitorCookie });
    assert.equal(resV.status, 400, `visitor ${qs}`);
    const resO = await call(server, 'GET', `/api/projects/${p}/profile${qs}`);
    assert.equal(resO.status, 400, `owner ${qs}`);
  }

  // 4. Visitor denials through direct HTTP requests for owner-only actions, ops, and mixed scan escalation.
  const deniedForVisitor = [
    ['POST', `/api/projects/${p}/profile/proposals`, { kind: 'scan' }],
    ['POST', `/api/projects/${p}/profile/proposals/p1/apply`, {}],
    ['POST', `/api/projects/${p}/kits/by-kind/devices/fold/review`, {}],
    ['GET', `/api/projects/${p}/engineering/templates/adr-1`],
    ['POST', `/api/projects/${p}/unlisted-owner-action`, {}],
    ['POST', `${base}/op`, { op: 'recordActual', args: ['r1', null, 4, 'days', '2026-12-05', 'Shipped'] }],
  ];
  for (const [method, url, body] of deniedForVisitor) {
    const res = await call(server, method, url, { remote, cookie: visitorCookie, ...(body ? { body } : {}) });
    assert.equal(res.status, 403, `${method} ${url}: ${res.text}`);
  }

  // Visitor CAN submit an interview/correction proposal on the mixed route.
  const vSuggest = await call(server, 'POST', `/api/projects/${p}/profile/proposals`, { remote, cookie: visitorCookie, body: { kind: 'correction' } });
  assert.equal(vSuggest.status, 200);
  assert.equal(vSuggest.json.kind, 'correction');

  // 5. Owner succeeds on owner-only routes, by-kind kit routes match before :k, kitProposers & kitCatalog dispatch cleanly.
  assert.equal((await post(server, `/api/projects/${p}/profile/proposals/p1/apply`, {})).status, 200);
  const byKind = await call(server, 'GET', `/api/projects/${p}/kits/by-kind/devices/fold-mini`);
  assert.equal(byKind.status, 200);
  assert.equal(byKind.json.matchedByKind, true);
  assert.equal((await post(server, `/api/projects/${p}/kits/by-kind/devices/fold-mini/review`, {})).status, 200);
  const proposedDev = await post(server, `/api/projects/${p}/kits`, { kind: 'devices', said: 'Add foldable' });
  assert.equal(proposedDev.status, 200);
  assert.equal(proposedDev.json.proposedKind, 'devices');
  const allKits = await call(server, 'GET', '/api/kits');
  assert.deepEqual(allKits.json.surfaces, [{ id: 'ios-widgets', name: 'iOS Widgets' }]);

  // 6. Registered op enforces requireBase (400 without base, 200 with current base).
  const noBase = await call(server, 'POST', `${base}/op`, { body: { op: 'recordActual', args: ['r1', null, 4, 'days', '2026-12-05', 'Shipped'] }, noBase: true });
  assert.equal(noBase.status, 400);
  const currentFp = (await call(server, 'GET', base)).json.revision;
  const withBase = await post(server, `${base}/op`, { op: 'recordActual', args: ['r1', null, 4, 'days', '2026-12-05', 'Shipped'], base: currentFp });
  assert.equal(withBase.status, 200);
  assert.equal(withBase.json.record.actuals.length, 1);

  // 7. Registered settingsValidator enforces policy on raw template writes too.
  const blockedTpl = await call(server, 'PUT', `/api/projects/${p}/files/templates/ours.md`, { body: { text: '# {{title}}\nFORBIDDEN_BY_POLICY\n' } });
  assert.equal(blockedTpl.status, 409);
  assert.match(blockedTpl.json.error, /playbook policy validator/);

  // 8. Legacy v1 handed-off fixture serves and exports cleanly over HTTP.
  const legacy = loadCoreFixture('legacy-v1-handoff');
  const legacyDir = path.join(dir, '.playout', 'features', 'legacy-old');
  fs.mkdirSync(legacyDir, { recursive: true });
  fs.writeFileSync(path.join(legacyDir, 'record.json'), JSON.stringify({ ...legacy, id: 'legacy-old' }, null, 2));
  const legacyGet = await call(server, 'GET', `/api/projects/${p}/features/legacy-old`);
  assert.equal(legacyGet.status, 200);
  assert.equal(legacyGet.json.fingerprint, R.recordFingerprint({ ...legacy, id: 'legacy-old' }));
  const legacyExport = await post(server, `/api/projects/${p}/features/legacy-old/export`, {});
  assert.equal(legacyExport.status, 200, legacyExport.text);
  assert.ok(legacyExport.json.files.includes('out/spec.md'));
});
