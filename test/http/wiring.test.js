import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { readCurrentProfile } from '../../src/server/profile-store.js';
import { profileFootingLine } from '../../src/core/profile.js';
import { outputs, settings } from '../server/helpers.js';
import { call, finished, layout, world } from './helpers.test.js';

const post = (server, url, body) => call(server, 'POST', url, { body });
const op = (server, base, name, ...args) => post(server, base + '/op', { op: name, args });

test('built-in packages are available through normal startup and a checked guess carries to another feature', async (t) => {
  let projectDir;
  const script = { layout: () => {
    const profile = projectDir ? readCurrentProfile(projectDir)?.profile : null;
    return profile ? { ...layout, footing_line: profileFootingLine(profile) } : layout;
  } };
  const { server, base, dir, p } = await world(t, { ready: true, script, deps: { packages: undefined } });
  projectDir = dir;
  const project = '/api/projects/' + p;
  for (const url of [
    project + '/profile', project + '/playbook/proposals', project + '/engineering/templates',
    project + '/kits/by-kind/surfaces', base + '/surfaces', base + '/gaps',
  ]) {
    assert.equal((await call(server, 'GET', url)).status, 200, url);
  }
  const kits = (await call(server, 'GET', '/api/kits')).json;
  assert.ok(kits.surfaces.some((kit) => kit.id === 'ios-widgets'));
  assert.ok(kits.presets.some((kit) => kit.id === 'sprint'));

  const handOff = await op(server, base, 'handOff');
  assert.equal(handOff.status, 200, handOff.text);
  const guesses = R.assumptions(handOff.json.record);
  assert.ok(guesses.some((item) => item.kind === 'navigation'));
  const items = guesses.map(({ kind, id }) => ({ kind, id, action: 'confirm' }));
  const payload = {
    op: 'accept', args: [{ items, profileBaseDigest: null }], base: handOff.json.fingerprint, requestId: 'check-guesses',
  };
  const accepted = await post(server, base + '/op', payload);
  assert.equal(accepted.status, 200, accepted.text);
  assert.equal(accepted.json.receipt.confirmed, items.length);
  const profile = readCurrentProfile(dir).profile;
  assert.equal(profile.navigation.evidence.kind, 'stated');
  assert.equal(profile.navigation.evidence.by, accepted.json.receipt.by);
  assert.equal(profile.navigation.pattern, handOff.json.record.stage.ground.navigation.pattern);
  assert.equal(accepted.json.record.handoff.snapshot.profile, null);
  assert.equal((await post(server, base + '/op', payload)).json.replayed, true);

  const created = await post(server, project + '/features', { brief: 'Try another habit.' });
  const next = project + '/features/' + created.json.record.id;
  const done = await finished(server, (await post(server, next + '/run', { auto: true })).json.job.id);
  assert.equal(done.state, 'done', done.error);
  const { record } = (await call(server, 'GET', next)).json;
  assert.equal(record.profileRef.digest, profile.digest);
  assert.ok(record.profileRef.used['navigation:main']);
  assert.ok(!R.assumptions(record).some((guess) => guess.kind === 'navigation' || guess.kind === 'component'));
});

test('HTTP and CLI default fixes to one scenario and auto stops before trimming an over-budget fix', async (t) => {
  const decisions = structuredClone(outputs.decisions);
  decisions.decisions = decisions.decisions.slice(0, 1);
  const { server, dir, p } = await world(t, {
    over: { allowance: { ...settings().allowance, n: 5 } }, script: { decisions }, deps: { packages: undefined },
  });
  const project = '/api/projects/' + p;
  const created = await post(server, project + '/features', { size: 'fix', brief: 'Keep the audit record.' });
  assert.equal(created.status, 200, created.text);
  assert.equal(created.json.record.brief.mode, 'single');
  const next = project + '/features/' + created.json.record.id;
  assert.ok((await call(server, 'GET', project)).json.features.some((f) => f.id === created.json.record.id && f.mode === 'single'));
  const askBeforeResearch = await post(server, next + '/ask', { question: 'Will this change the weekly totals?' });
  assert.equal(askBeforeResearch.status, 409, askBeforeResearch.text);
  assert.match(askBeforeResearch.json.error, /Run research from the brief/);

  const cli = JSON.parse(execFileSync(process.execPath, ['bin/playout.js', 'new', dir, '--brief', 'Fix the clock.', '--size', 'fix', '--json'], { encoding: 'utf8' }));
  assert.equal(cli.brief.mode, 'single');
  const full = await post(server, project + '/features', { size: 'fix', mode: 'standard', brief: 'Full path.' });
  assert.equal(R.briefMode(full.json.record), 'standard');

  const job = await finished(server, (await post(server, next + '/run', { auto: true })).json.job.id);
  assert.equal(job.state, 'failed');
  assert.match(job.error, /against an allowance of 5 days/);
  const { record } = (await call(server, 'GET', next)).json;
  assert.equal(record.choices.frequency.option, 'weekly');
  assert.ok(!record.thin.frequency);
  assert.equal(R.scenarios(record, 2).length, 0);
  assert.equal(record.stage.layout, undefined);
});

test('an engineering exclusion cannot be bypassed through the choice endpoint', async (t) => {
  const { server, base } = await world(t, { ready: true, deps: { packages: undefined } });
  const flagged = await op(server, base, 'flagEngineeringQuestion', {
    title: 'Scheduling limits', question: 'Can the service support weekly scheduling?',
    decisions: ['frequency'], options: ['frequency/weekly'], owner: 'Morgan',
  });
  assert.equal(flagged.status, 200, flagged.text);
  const resolved = await op(server, base, 'resolveEngineeringRef', flagged.json.record.engineeringRefs[0].id, {
    owner: 'Morgan', link: 'docs/adr/weekly-schedule.md',
    effects: [{ kind: 'exclude', decision: 'frequency', option: 'weekly', why: 'The service supports daily schedules only.' }],
  });
  assert.equal(resolved.status, 200, resolved.text);
  const rejected = await op(server, base, 'choose', 'frequency', 'weekly');
  assert.equal(rejected.status, 409, rejected.text);
  assert.match(rejected.json.error, /supports daily schedules only/);
  const { record } = (await call(server, 'GET', base)).json;
  assert.equal(record.choices.frequency, resolved.json.record.choices.frequency);
  assert.equal(record.choices.frequency, undefined, 'an excluded choice is reopened for product');
});

test('a new feature takes its devices with its brief, from the project\'s only', async (t) => {
  const { server, p } = await world(t, { deps: { packages: undefined } });
  const project = '/api/projects/' + p;
  const created = await post(server, project + '/features', { brief: 'Share a habit.', targets: ['duo'] });
  assert.equal(created.status, 200, created.text);
  assert.deepEqual(created.json.record.targets, ['duo']);
  const read = (await call(server, 'GET', project + '/features/' + created.json.record.id)).json.record;
  assert.deepEqual(read.targets, ['duo']);

  const unknown = await post(server, project + '/features', { brief: 'Share a habit.', targets: ['ipad'] });
  assert.equal(unknown.status, 400);
  assert.match(unknown.json.error, /not a target this app ships to/);
  assert.equal((await post(server, project + '/features', { brief: 'Share a habit.', targets: [] })).status, 400);
  assert.equal((await post(server, project + '/features', { brief: 'Share a habit.', targets: 'duo' })).status, 400);
  // Without a choice, a feature starts with every device the project ships to.
  const plain = await post(server, project + '/features', { brief: 'Archive a habit.' });
  assert.equal(plain.json.record.targets, undefined);
});
