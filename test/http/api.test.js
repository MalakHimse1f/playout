import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { readRecord, saveRecord } from '../../src/server/store.js';
import { outputs, tempDir, useHome, write } from '../server/helpers.js';
import { VISITOR_ADDRESS, call, finished, join, serve, world } from './helpers.test.js';

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const logOf = (dir, f) => fs.readFileSync(path.join(dir, '.playout', 'features', f, 'log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

test('the owner is named after the system user, sits in the Owner seat, and can change both', async (t) => {
  const { server } = await world(t);
  const me = await call(server, 'GET', '/api/me');
  assert.equal(me.status, 200);
  assert.equal(me.json.owner, true);
  assert.equal(me.json.seat, 'owner');
  assert.ok(me.json.name);
  assert.deepEqual(me.json.share, { on: false });
  assert.match(me.json.version, /^\d+\.\d+\.\d+/);
  assert.equal(me.headers['x-playout'], me.json.version);

  const changed = await call(server, 'POST', '/api/me', { body: { name: '  Sam ', seat: 'product' } });
  assert.deepEqual([changed.status, changed.json.name, changed.json.seat], [200, 'Sam', 'product']);
  assert.equal((await call(server, 'GET', '/api/me', { cookie: changed.cookie })).json.name, 'Sam');

  for (const body of [{ name: '', seat: 'product' }, { name: 'Sam', seat: 'agent' }, { name: 'x'.repeat(61), seat: 'lead' }, { name: 'a\nb', seat: 'lead' }]) {
    assert.equal((await call(server, 'POST', '/api/me', { body })).status, 400, JSON.stringify(body));
  }
});

test('each of the owner\'s browsers keeps its own seat', async (t) => {
  const { server, base, dir, f } = await world(t, { ready: true });
  const first = await call(server, 'GET', '/api/me');
  assert.match(first.setCookie, /^playout_owner=[\w-]{16}; HttpOnly; SameSite=Lax; Path=\/$/);
  const one = first.cookie;
  const two = (await call(server, 'GET', '/')).cookie;
  assert.notEqual(one, two);
  const sit = (cookie, name, seat) => call(server, 'POST', '/api/me', { cookie, body: { name, seat } });
  assert.equal((await sit(one, 'Pia', 'product')).setCookie, undefined, 'a browser keeps its cookie');
  await sit(two, 'Eng', 'engineering');
  const who = async (cookie) => {
    const { name, seat, owner } = (await call(server, 'GET', '/api/me', { cookie })).json;
    return [name, seat, owner];
  };
  assert.deepEqual(await who(one), ['Pia', 'product', true]);
  assert.deepEqual(await who(two), ['Eng', 'engineering', true]);
  assert.deepEqual(await who(undefined), [first.json.name, 'owner', true]);

  for (const [cookie, text] of [[one, 'From product.'], [two, 'From engineering.']]) {
    await call(server, 'POST', `${base}/op`, { cookie, body: { op: 'comment', args: [{ on: { kind: 'decision', ref: 'frequency' }, kind: 'scope', text }] } });
  }
  assert.deepEqual(logOf(dir, f).slice(-2).map((l) => [l.by, l.seat]), [['Pia', 'product'], ['Eng', 'engineering']]);
});

test('providers and kits', async (t) => {
  const server = await serve(t);
  assert.deepEqual((await call(server, 'GET', '/api/providers')).json, [{ id: 'claude', available: true }]);
  const kits = (await call(server, 'GET', '/api/kits')).json;
  const iphone = kits.devices.find((d) => d.id === 'iphone');
  assert.equal(iphone.name, 'iPhone 17');
  assert.deepEqual(iphone.states.map((s) => s.id), ['portrait', 'landscape']);
  assert.deepEqual(kits.components.map(({ id }) => id), ['swiftui', 'compose-material3', 'mui', 'shadcn']);
  assert.deepEqual([...kits.templates].sort(), ['checklist', 'ears', 'gwt', 'story']);
});

test('projects are listed, read and added', async (t) => {
  const { server, p, dir, f } = await world(t, { files: { 'AGENTS.md': 'Repo law.\n' } });
  const list = (await call(server, 'GET', '/api/projects')).json;
  assert.equal(list.length, 1);
  assert.deepEqual(Object.keys(list[0]).sort(), ['dir', 'features', 'id', 'kit', 'name', 'targets', 'unit', 'updated']);
  assert.deepEqual([list[0].name, list[0].kit, list[0].unit, list[0].features], ['Habits', 'swiftui', 'days', 1]);
  assert.match(p, /^[a-z0-9-]+$/);

  const one = (await call(server, 'GET', `/api/projects/${p}`)).json;
  assert.equal(one.id, p);
  assert.equal(one.dir, dir);
  assert.equal(one.settings.name, 'Habits');
  assert.match(one.projectMd, /habit tracker/);
  assert.match(one.teamMd, /Given, When, Then/);
  assert.equal(one.repoAgentsMd, 'Repo law.\n');
  assert.equal(one.hasRepo, true);
  assert.deepEqual(Object.keys(one.features[0]).sort(), ['id', 'mode', 'origin', 'size', 'step', 'steps', 'title', 'updated', 'waits']);
  assert.deepEqual([one.features[0].id, one.features[0].size, one.features[0].step], [f, 'feature', 'brief']);

  const other = tempDir(t);
  const added = await call(server, 'POST', '/api/projects', { body: { name: 'Notes', dir: other, targets: ['iphone', 'duo/closed'] } });
  assert.equal(added.status, 200);
  assert.equal(added.json.name, 'Notes');
  assert.deepEqual(added.json.settings.targets, [{ id: 'iphone', states: ['portrait'] }, { id: 'duo', states: ['closed'] }]);
  const own = await call(server, 'POST', '/api/projects', { body: { name: 'No repo yet' } });
  assert.equal(own.json.hasRepo, false);
  assert.equal((await call(server, 'GET', '/api/projects')).json.length, 3);
  assert.equal((await call(server, 'GET', `/api/projects/${added.json.id}`)).json.name, 'Notes', 'the id is stable');
});

test('adding a project says whether it was created or one that is there was opened', async (t) => {
  useHome(t);
  const server = await serve(t);
  const add = (body) => call(server, 'POST', '/api/projects', { body });

  const first = await add({ name: 'Notes', kit: null });
  assert.equal(first.status, 200, first.text);
  assert.deepEqual([first.json.outcome, first.json.settings.kit], ['created', null]);
  const again = await add({ name: 'Notes', kit: 'swiftui', targets: ['duo'] });
  assert.deepEqual([again.json.outcome, again.json.id, again.json.settings], ['opened an existing project', first.json.id, first.json.settings]);

  const dir = tempDir(t);
  assert.equal((await add({ name: 'Mine', dir })).json.outcome, 'created');
  const reopened = await add({ name: 'Other name', dir, kit: null });
  assert.deepEqual([reopened.json.outcome, reopened.json.name, reopened.json.settings.kit], ['opened an existing project', 'Mine', null]);
  assert.equal((await add({ name: 'Bad', kit: '' })).status, 400);
});

test('the bundled example opens a local project and matching prototype without agents', async (t) => {
  useHome(t);
  const server = await serve(t, { deps: { detectProviders: async () => [] } });
  const open = () => call(server, 'POST', '/api/examples/trail-notes', { body: {} });
  const [first, second] = await Promise.all([open(), open()]);
  assert.equal(first.status, 200, first.text);
  assert.deepEqual(first.json, second.json);
  const { projectId, featureId } = first.json;
  const project = (await call(server, 'GET', `/api/projects/${projectId}`)).json;
  assert.equal(project.hasRepo, false);
  assert.equal(project.features.length, 1);
  const feature = (await call(server, 'GET', `/api/projects/${projectId}/features/${featureId}`)).json;
  assert.deepEqual(feature.record.runs, []);
  assert.equal(feature.prototypeRevision, R.specVersion(feature.record));
  assert.ok(feature.files.includes('out/spec.md'));
  assert.ok(feature.files.includes('out/prototype.html'));
  const base = `/api/projects/${projectId}/features/${featureId}`;
  const update = await call(server, 'POST', `${base}/op`, { body: { op: 'changeConcept', args: ['deep', false, 'web/phone', false] } });
  assert.equal(update.status, 200, update.text);
  const run = await call(server, 'POST', `${base}/run`, { body: { stage: 'layout' } });
  assert.equal(run.status, 409, run.text);
  assert.match(run.json.error, /Redraw decisions in Brief/);
});

test('a Codex-only install starts new projects on Codex and keeps routing on reopen', async (t) => {
  useHome(t);
  const providers = [
    { id: 'claude', available: false },
    { id: 'codex', available: true },
  ];
  const server = await serve(t, { deps: { detectProviders: async () => providers } });
  const body = { name: 'Solo with Codex' };
  const added = await call(server, 'POST', '/api/projects', { body });
  assert.equal(added.status, 200, added.text);
  assert.deepEqual(added.json.settings.routing, { default: { provider: 'codex' } });
  providers[0].available = true;
  const reopened = await call(server, 'POST', '/api/projects', { body });
  assert.deepEqual(reopened.json.settings.routing, added.json.settings.routing);
  const second = await call(server, 'POST', '/api/projects', { body: { name: 'Both agents' } });
  assert.equal(second.json.settings.routing.default.provider, 'claude');
});

test('a project that cannot be added is refused', async (t) => {
  const server = await serve(t);
  const dir = tempDir(t);
  for (const body of [{}, { name: 5 }, { name: 'x', dir: 'relative/path' }, { name: 'x', dir: path.join(dir, 'missing') }, { name: 'x', dir, kit: '../../etc' }, { name: 'x', dir, targets: 'iphone' }, { name: 'x', dir, targets: [3] }]) {
    const response = await call(server, 'POST', '/api/projects', { body });
    assert.equal(response.status, 400, JSON.stringify(body));
  }
  assert.equal(fs.existsSync(path.join(dir, 'missing')), false);
  assert.equal((await call(server, 'GET', '/api/projects/nope')).status, 404);
});

test('project files are written, and playout.json is checked first', async (t) => {
  const { server, p, dir } = await world(t);
  const file = (name) => path.join(dir, '.playout', name);
  const put = (name, text) => call(server, 'PUT', `/api/projects/${p}/files/${name}`, { body: { text } });

  assert.equal((await put('PROJECT.md', '# New\n')).status, 200);
  assert.equal(fs.readFileSync(file('PROJECT.md'), 'utf8'), '# New\n');
  assert.equal((await put('AGENTS.md', 'Rules.\n')).status, 200);

  const settings = readJson(file('playout.json'));
  assert.equal((await put('playout.json', JSON.stringify({ ...settings, unit: 'points', allowance: { ...settings.allowance, basis: 'We estimate relative effort.' } }))).json.settings.unit, 'points');

  const before = fs.readFileSync(file('playout.json'), 'utf8');
  const broken = [
    '{ nope', '[]', 'null', '"x"', JSON.stringify({ name: 'x', targets: [] }), JSON.stringify({ v: 1, targets: [] }),
    JSON.stringify({ v: 1, name: 'x' }), JSON.stringify({ v: 1, name: 'x', targets: ['iphone'] }),
    JSON.stringify({ v: 1, name: 'x', targets: [{ id: 'iphone' }] }), JSON.stringify({ ...settings, kit: '../x' }),
    JSON.stringify({ ...settings, routing: 'claude' }),
  ];
  for (const text of broken) {
    const response = await put('playout.json', text);
    assert.equal(response.status, 400, text);
    assert.ok(response.json.error);
  }
  assert.equal(fs.readFileSync(file('playout.json'), 'utf8'), before, 'a refused write changes nothing');

  assert.equal((await put('secrets.txt', 'x')).status, 404);
  assert.equal((await call(server, 'PUT', `/api/projects/${p}/files/PROJECT.md`, { body: { text: 4 } })).status, 400);
});

test('approved set-up changes are applied, all or none', async (t) => {
  const { server, p, dir } = await world(t);
  const file = (name) => path.join(dir, '.playout', name);
  fs.writeFileSync(file('PROJECT.md'), '# Habits\r\n\r\nOne user.\r\n');
  const apply = (changes) => call(server, 'POST', `/api/projects/${p}/setup/apply`, { body: { changes } });

  const done = await apply([
    { file: 'playout.json', find: '"unit": "days"', replace: '"unit": "points"', why: 'x' },
    { file: 'playout.json', find: '"basis": "one piece of work"', replace: '"basis": "Compare relative effort."' },
    { file: 'PROJECT.md', find: '# Habits\n\nOne user.', replace: '# Habits\n\nTwo users cost $1.' },
    { file: 'AGENTS.md', replace: 'No Gherkin.' },
  ]);
  assert.equal(done.status, 200, done.text);
  assert.equal(done.json.settings.unit, 'points');
  assert.equal(fs.readFileSync(file('PROJECT.md'), 'utf8'), '# Habits\r\n\r\nTwo users cost $1.\r\n');
  assert.match(done.json.teamMd, /Given, When, Then\.\n+No Gherkin\.\n$/);

  const before = fs.readFileSync(file('AGENTS.md'), 'utf8');
  const missing = await apply([{ file: 'AGENTS.md', replace: 'Extra.' }, { file: 'PROJECT.md', find: 'not there', replace: 'x' }]);
  assert.equal(missing.status, 409);
  assert.match(missing.json.error, /PROJECT\.md/);
  assert.equal(fs.readFileSync(file('AGENTS.md'), 'utf8'), before);

  assert.equal((await apply([{ file: 'playout.json', find: '"v": 2', replace: '"v": ,' }])).status, 400);
  for (const changes of [undefined, [], [{ file: '../x', replace: 'y' }], [{ file: 'AGENTS.md' }], [{ file: 'AGENTS.md', find: '', replace: 'y' }], 'x']) {
    assert.equal((await apply(changes)).status, 400, JSON.stringify(changes));
  }
});

test('a feature is created and read with its log and files', async (t) => {
  const { server, p, dir } = await world(t);
  const made = await call(server, 'POST', `/api/projects/${p}/features`, { body: { brief: '# Streaks\n\nShow them.', size: 'improvement' } });
  assert.equal(made.status, 200, made.text);
  assert.deepEqual([made.json.record.id, made.json.record.title, made.json.record.brief.size], ['streaks', 'Streaks', 'improvement']);
  const feature = path.join(dir, '.playout', 'features', 'streaks');
  write(feature, { 'out/spec.md': 'x', 'out/orders/a.md': 'x', 'shots/a.png': 'x', 'compare/index.html': 'x', 'private.txt': 'x' });
  fs.appendFileSync(path.join(feature, 'log.jsonl'), `${Array.from({ length: 250 }, (_, i) => JSON.stringify({ op: 'n', i })).join('\n')}\nnot json\n`);

  const read = (await call(server, 'GET', `/api/projects/${p}/features/streaks`)).json;
  assert.equal(read.record.id, 'streaks');
  assert.equal(read.log.length, 200, 'the last 200 entries; a broken line is not one');
  assert.equal(read.log.at(-1).i, 249);
  assert.deepEqual(read.files, ['out/orders/a.md', 'out/spec.md', 'shots/a.png', 'compare/index.html']);

  for (const body of [{}, { brief: '  ' }, { brief: 'x', size: 'huge' }, { brief: 'x', title: 3 }]) {
    assert.equal((await call(server, 'POST', `/api/projects/${p}/features`, { body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await call(server, 'GET', `/api/projects/${p}/features/nope`)).status, 404);
  assert.equal((await call(server, 'GET', `/api/projects/${p}/features/NOPE!`)).status, 404);
});

test('an operation runs as the person in the session and is saved with a log line', async (t) => {
  const { server, base, dir, f } = await world(t, { ready: true });
  const { cookie } = await call(server, 'POST', '/api/me', { body: { name: 'Pia', seat: 'product' } });
  const response = await call(server, 'POST', `${base}/op`, {
    cookie,
    body: { op: 'comment', args: [{ on: { kind: 'decision', ref: 'frequency' }, kind: 'scope', text: 'Less.', extra: 1 }], who: { by: 'Mallory', seat: 'engineering' }, by: 'Mallory' },
  });
  assert.equal(response.status, 200, response.text);
  const made = response.json.record.comments.at(-1);
  assert.deepEqual([made.author, made.seat, made.text], ['Pia', 'product', 'Less.']);
  assert.deepEqual(made.on, { kind: 'decision', ref: 'frequency' });
  assert.ok(Date.parse(made.at));
  const last = logOf(dir, f).at(-1);
  assert.deepEqual([last.op, last.by, last.seat], ['comment', 'Pia', 'product']);
});

test('a refused operation is a 409 with the reason and changes nothing', async (t) => {
  const { server, base } = await world(t, { ready: true });
  const { cookie } = await call(server, 'POST', '/api/me', { body: { name: 'Pia', seat: 'product' } });
  const before = (await call(server, 'GET', base)).json.record;
  const response = await call(server, 'POST', `${base}/op`, { cookie, body: { op: 'reprice', args: ['frequency', 'weekly', 2, 'cheaper'] } });
  assert.equal(response.status, 409);
  assert.equal(response.json.error, 'Only engineering corrects a price.');
  assert.deepEqual((await call(server, 'GET', base)).json.record, before);
});

test('only the listed record operations can be called, with arguments of the right kind', async (t) => {
  const { server, base } = await world(t, { ready: true });
  const op = (body) => call(server, 'POST', `${base}/op`, { body });
  for (const name of ['applyStage', 'newRecord', 'constructor', '__proto__', 'toString', 'totals', 'default', 5, undefined]) {
    assert.equal((await op({ op: name, args: [] })).status, 400, String(name));
  }
  const wrong = [
    { op: 'comment', args: ['x'] },
    { op: 'comment', args: [{ on: { kind: 'decision', ref: 5 }, kind: 'scope', text: 'x' }] },
    { op: 'comment', args: [{ on: { kind: 'decision', ref: 'frequency' }, kind: 'scope', text: 5 }] },
    { op: 'choose', args: ['frequency'] },
    { op: 'choose', args: ['frequency', 'weekly', { by: 'x' }] },
    { op: 'setSlice', args: ['history', '2'] },
    { op: 'reprice', args: ['frequency', 'weekly', 'two', 'why'] },
    { op: 'reply', args: ['c1', 5] },
    { op: 'addVersion', args: ['c1', { name: 'n', kind: 'new-option', why: 'w', option: { id: 'x' } }] },
    { op: 'choose', args: 'frequency' },
  ];
  for (const body of wrong) assert.equal((await op(body)).status, 400, JSON.stringify(body));
});

test('lead acts for product or engineering, and says which seat to take before backing', async (t) => {
  const { server, base, dir, f } = await world(t, { ready: true });
  const { cookie } = await call(server, 'POST', '/api/me', { body: { name: 'Lee', seat: 'lead' } });
  const sit = (seat) => call(server, 'POST', '/api/me', { cookie, body: { name: 'Lee', seat } });
  const op = (name, ...args) => call(server, 'POST', `${base}/op`, { cookie, body: { op: name, args } });

  const chosen = await op('choose', 'history', 'month');
  assert.equal(chosen.status, 200, chosen.text);
  assert.equal(chosen.json.record.choices.history.by, 'Lee');
  assert.deepEqual([logOf(dir, f).at(-1).seat, logOf(dir, f).at(-1).via], ['product', 'lead']);

  const priced = await op('reprice', 'history', 'month', 4, 'We have a grid already.');
  assert.equal(priced.status, 200, priced.text);
  assert.equal(logOf(dir, f).at(-1).seat, 'engineering');

  const commented = await op('comment', { on: { kind: 'decision', ref: 'missed' }, kind: 'scope', text: 'Why?' });
  const id = commented.json.record.comments.at(-1).id;
  assert.equal(commented.json.record.comments.at(-1).seat, 'lead');

  const backed = await op('back', id, 'keep');
  assert.equal(backed.status, 409);
  assert.match(backed.json.error, /seat/);

  for (const seat of ['product', 'engineering']) {
    await sit(seat);
    assert.equal((await op('back', id, 'keep')).status, 200);
  }
  await sit('lead');
  const settled = await op('settle', id);
  assert.equal(settled.status, 200, settled.text);
  assert.equal(settled.json.record.comments.at(-1).state, 'settled');
});

test('the operations that need the project get it', async (t) => {
  const { server, base } = await world(t, { ready: true });
  const op = (name, ...args) => call(server, 'POST', `${base}/op`, { body: { op: name, args } });
  const excepted = await op('grantException', 'Ship it.');
  assert.equal(excepted.status, 200, excepted.text);
  assert.equal(typeof excepted.json.record.exceptions.at(-1).over, 'number');
  const handed = await op('handOff');
  assert.ok([200, 409].includes(handed.status), handed.text);
});

test('export writes the outputs and names them', async (t) => {
  const { server, base } = await world(t, { ready: true });
  const response = await call(server, 'POST', `${base}/export`, { body: {} });
  assert.equal(response.status, 200, response.text);
  assert.ok(response.json.files.includes('out/spec.md'));
  assert.ok(response.json.files.includes('out/backlog.json'));
});

test('unknown routes and methods', async (t) => {
  const { server, base } = await world(t);
  assert.equal((await call(server, 'DELETE', '/api/me')).status, 404);
  assert.equal((await call(server, 'GET', `${base}/op`)).status, 404);
  assert.equal((await call(server, 'POST', '/web/app.js', { body: {} })).status, 404);
  assert.equal((await call(server, 'GET', '/api/jobs/nope')).status, 404);
  assert.equal((await call(server, 'POST', '/api/jobs/nope/stop', { body: {} })).status, 404);
});

test('a feature is logged as created by the person who created it', async (t) => {
  const { server, p, dir } = await world(t);
  const { cookie } = await call(server, 'POST', '/api/me', { body: { name: 'Pia', seat: 'product' } });
  const made = await call(server, 'POST', `/api/projects/${p}/features`, { cookie, body: { brief: 'Add reminders.' } });
  assert.equal(made.status, 200, made.text);
  const [first] = logOf(dir, made.json.record.id);
  assert.deepEqual([first.op, first.by, first.seat], ['new', 'Pia', 'product']);
});

// ---------- task 4: a project's own spec template ----------

const OURS = '# Our format: {{title}}\n\n{{#scenarios}}\n* {{title}}: {{thenClause}}\n{{/scenarios}}\n';

test('a project with its own template gets it in the settings, exports in it, and never saves its text', async (t) => {
  const { server, p, base, dir, f } = await world(t, { ready: true, files: { '.playout/templates/ours.md': OURS } });
  const legacy = readRecord(dir, f);
  delete legacy.playbookPin;
  saveRecord(dir, legacy);
  const file = path.join(dir, '.playout', 'playout.json');
  const settings = readJson(file);
  settings.playbook.template = 'templates/ours.md';
  const saved = await call(server, 'PUT', `/api/projects/${p}/files/playout.json`, { body: { text: JSON.stringify(settings) } });
  assert.equal(saved.json.settings.templateText, OURS);

  const exported = await call(server, 'POST', `${base}/export`, { body: {} });
  assert.equal(exported.status, 200, exported.text);
  const spec = fs.readFileSync(path.join(dir, '.playout', 'features', f, 'out', 'spec.md'), 'utf8');
  assert.match(spec, /# Our format: Habit tracker/);

  // The app writes back the settings it was given.
  const again = await call(server, 'PUT', `/api/projects/${p}/files/playout.json`, { body: { text: JSON.stringify(saved.json.settings) } });
  assert.equal(again.json.settings.templateText, OURS);
  assert.equal(readJson(file).templateText, undefined);

  assert.equal((await call(server, 'GET', base)).json.problem, undefined);

  fs.rmSync(path.join(dir, '.playout', 'templates', 'ours.md'));
  const why = /^The spec template "templates\/ours\.md" is missing: there is no file \.playout\/templates\/ours\.md/;
  const missing = await call(server, 'POST', `${base}/export`, { body: {} });
  assert.equal(missing.status, 409, missing.text);
  assert.match(missing.json.error, why);
  assert.match((await call(server, 'GET', base)).json.problem, why);
  const handed = await call(server, 'POST', `${base}/op`, { body: { op: 'handOff', args: [] } });
  assert.equal(handed.status, 409, handed.text);
  assert.equal(handed.json.error, missing.json.error);
});

test('settings may only name a built-in template or a file the project has', async (t) => {
  const { server, p, dir } = await world(t);
  const file = path.join(dir, '.playout', 'playout.json');
  const url = `/api/projects/${p}`;
  const naming = (template) => {
    const settings = readJson(file);
    settings.playbook.template = template;
    return call(server, 'PUT', `${url}/files/playout.json`, { body: { text: JSON.stringify(settings) } });
  };
  for (const bad of ['user-story', 'templates/ours.md', '../outside.md', 7]) {
    const refused = await naming(bad);
    assert.equal(refused.status, 400, String(bad));
    assert.match(refused.json.error, /there is no spec template .*gwt, ears, story, checklist/);
  }
  assert.equal((await naming('story')).status, 200);
  assert.deepEqual((await call(server, 'GET', url)).json.templates, []);

  assert.equal((await call(server, 'GET', `${url}/files/templates/ours.md`)).status, 404);
  const broken = await call(server, 'PUT', `${url}/files/templates/ours.md`, { body: { text: '{{#scenarios}}\n{{title}}\n' } });
  assert.equal(broken.status, 400);
  assert.match(broken.json.error, /^templates\/ours\.md was not saved: Template: \{\{#scenarios\}\} is never closed/);
  for (const name of ['ours.txt', '.hidden.md', 'a%2Fb.md', '..%2Fplayout.json']) {
    const refused = await call(server, 'PUT', `${url}/files/templates/${name}`, { body: { text: OURS } });
    assert.ok(refused.status === 400, `${name}: ${refused.status}`);
  }
  const written = await call(server, 'PUT', `${url}/files/templates/ours.md`, { body: { text: OURS } });
  assert.equal(written.status, 200, written.text);
  assert.deepEqual(written.json.templates, ['templates/ours.md']);
  const read = (await call(server, 'GET', `${url}/files/templates/ours.md`)).json;
  assert.deepEqual(read, { name: 'templates/ours.md', text: OURS, revision: createHash('sha256').update(OURS).digest('hex') }, 'with its revision, the SHA-256 of its bytes');
  assert.equal((await naming('templates/ours.md')).json.settings.templateText, OURS);
});

const RAW = '# {{title}}\n\n{{#scenarios}}\n* {{title}}\n{{#states}}\n  - {{.}}\n{{/states}}\n{{/scenarios}}\n';
const RAW_WHY = /\{\{\.\}\} inside states is a whole item\. Name a field there instead: \{\{state\}\} or \{\{text\}\}\./;

test('a template that would print raw records is refused wherever it is saved or applied', async (t) => {
  const { server, p, dir } = await world(t, { files: { '.playout/templates/raw.md': RAW } });
  const url = `/api/projects/${p}`;
  const file = path.join(dir, '.playout', 'playout.json');
  const before = fs.readFileSync(file, 'utf8');
  const written = await call(server, 'PUT', `${url}/files/templates/ours.md`, { body: { text: RAW } });
  assert.equal(written.status, 400, written.text);
  assert.match(written.json.error, /^templates\/ours\.md was not saved: The spec would print “\[object Object\]”\./);
  assert.match(written.json.error, RAW_WHY);
  assert.equal(fs.existsSync(path.join(dir, '.playout', 'templates', 'ours.md')), false);

  // A settings save that names one that is already on disk.
  const named = JSON.parse(before);
  named.playbook.template = 'templates/raw.md';
  const saved = await call(server, 'PUT', `${url}/files/playout.json`, { body: { text: JSON.stringify(named) } });
  assert.equal(saved.status, 400, saved.text);
  assert.match(saved.json.error, /^playout\.json was not saved: templates\/raw\.md cannot be used as it is\./);
  assert.match(saved.json.error, RAW_WHY);

  const setting = { file: 'playout.json', find: '"template": "gwt"', replace: '"template": "templates/raw.md"' };
  const apply = (changes) => call(server, 'POST', `${url}/setup/apply`, { body: { changes } });
  const naming = await apply([setting]);
  assert.equal(naming.status, 400, naming.text);
  assert.match(naming.json.error, RAW_WHY);
  const proposed = await apply([{ file: 'templates/ours.md', before: null, after: RAW }, { ...setting, replace: '"template": "templates/ours.md"' }]);
  assert.equal(proposed.status, 400, proposed.text);
  assert.match(proposed.json.error, RAW_WHY);
  assert.equal(fs.existsSync(path.join(dir, '.playout', 'templates', 'ours.md')), false, 'all or none');
  assert.equal(fs.readFileSync(file, 'utf8'), before);

  // The same apply may correct the file it names.
  const corrected = await apply([{ file: 'templates/raw.md', before: RAW, after: OURS }, setting]);
  assert.equal(corrected.status, 200, corrected.text);
  assert.equal(corrected.json.settings.templateText, OURS);
});

test('a set-up reply whose template would print raw records is sent back with the sentence', async (t) => {
  const proposal = (text) => ({
    reply: 'Your format, as a template.',
    template: { path: 'templates/ours.md', why: 'Your past specs look like this.', text },
    changes: [{ file: 'playout.json', why: 'Use it.', find: '"template": "gwt"', replace: '"template": "templates/ours.md"' }],
    refused: [], notes: [],
  });
  const { server, p, agent } = await world(t, { script: { setup: [proposal(RAW), proposal(OURS)] }, over: { playbook: { template: 'gwt' } } });
  const job = await finished(server, (await call(server, 'POST', `/api/projects/${p}/setup`, { body: { said: 'We write our own way.' } })).json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.equal(job.result.changes[0].after, OURS);
  const asked = agent.calls.filter((c) => c.stage === 'setup');
  assert.equal(asked.length, 2);
  assert.match(asked[1].prompt, RAW_WHY);
});

test('only the owner reads or writes a template', async (t) => {
  const { server, p } = await world(t, { share: true, files: { '.playout/templates/ours.md': OURS } });
  const cookie = await join(server);
  for (const [method, body] of [['GET'], ['PUT', { text: OURS }]]) {
    const refused = await call(server, method, `/api/projects/${p}/files/templates/ours.md`, { body, cookie, remote: VISITOR_ADDRESS });
    assert.equal(refused.status, 403, method);
  }
});

test('set-up proposes a template, which is applied with the setting that names it', async (t) => {
  const proposal = {
    reply: 'Your format, as a template.',
    template: { path: 'templates/ours.md', why: 'Your past specs look like this.', text: OURS },
    changes: [{ file: 'playout.json', why: 'Use it.', find: '"template": "gwt"', replace: '"template": "templates/ours.md"' }],
    refused: [], notes: [],
  };
  // First it names a template that does not exist, which sends the reply back.
  const unknown = { ...proposal, template: undefined, changes: [{ ...proposal.changes[0], replace: '"template": "user-story"' }] };
  const setup = [unknown, proposal];
  const { server, p, dir, agent } = await world(t, { script: { setup }, over: { playbook: { template: 'gwt' } } });
  const url = `/api/projects/${p}`;
  const job = await finished(server, (await call(server, 'POST', `${url}/setup`, { body: { said: 'We write our own way.' } })).json.job.id);
  assert.equal(job.state, 'done', job.error);
  const asked = agent.calls.filter((c) => c.stage === 'setup');
  assert.equal(asked.length, 2);
  assert.match(asked[0].prompt, /## spec templates\nBuilt in: gwt, ears, story, checklist\.\nThe project's own files: none\./);
  assert.match(asked[0].prompt, /template\?: \{/);
  assert.match(asked[1].prompt, /no spec template "user-story"/);

  assert.deepEqual(Object.keys(job.result).sort(), ['base', 'changes', 'notes', 'proposedBy', 'refused', 'reply']);
  const [file, setting] = job.result.changes;
  assert.deepEqual(file, { file: 'templates/ours.md', why: proposal.template.why, before: null, after: OURS });
  assert.deepEqual(setting, proposal.changes[0]);

  const apply = (changes) => call(server, 'POST', `${url}/setup/apply`, { body: { changes } });
  const template = path.join(dir, '.playout', 'templates', 'ours.md');
  assert.equal((await apply([setting])).status, 400, 'the setting alone names a file that is not there');
  const stale = await apply([{ ...file, before: 'something else' }, setting]);
  assert.equal(stale.status, 409, stale.text);
  assert.match(stale.json.error, /templates\/ours\.md has changed/);
  assert.equal((await apply([{ ...file, after: '{{#ready}}' }, setting])).status, 400, 'a template that cannot be filled');
  assert.equal(fs.existsSync(template), false, 'all or none');

  const applied = await apply([file, setting]);
  assert.equal(applied.status, 200, applied.text);
  assert.deepEqual([applied.json.settings.playbook.template, applied.json.settings.templateText], ['templates/ours.md', OURS]);
  assert.deepEqual(applied.json.templates, ['templates/ours.md']);

  const second = await apply([{ ...file, before: OURS, after: `${OURS}\nEnd.\n` }]);
  assert.equal(second.status, 200, second.text);
  assert.equal(fs.readFileSync(template, 'utf8'), `${OURS}\nEnd.\n`);
});

// ---------- task 5: the price of a scenario by convention ----------

test('engineering corrects the price of a scenario by convention with a null option', async (t) => {
  const { server, base, dir, f } = await world(t);
  const line = { id: 'check-in', text: 'One tap checks a habit in', source: 'common to habit trackers', footing: 'assumed', given: 'a habit is due', when: 'the user taps it', then: 'The row shows a check.', cost: { n: 1, lo: 1, hi: 1, basis: 'one row' }, screen: 'today' };
  const { record } = R.applyStage(readRecord(dir, f), 'decisions', { ...outputs.decisions, settled: [line] });
  saveRecord(dir, record);
  const { cookie } = await call(server, 'GET', '/api/me');
  const op = (...args) => call(server, 'POST', `${base}/op`, { cookie, body: { op: 'reprice', args } });
  const sit = (name, seat) => call(server, 'POST', '/api/me', { cookie, body: { name, seat } });

  await sit('Pia', 'product');
  assert.equal((await op('check-in', null, 2.5, 'It also needs undo.')).status, 409);
  await sit('Lee', 'lead');
  const priced = await op('check-in', null, 2.5, 'It also needs undo.');
  assert.equal(priced.status, 200, priced.text);
  assert.deepEqual([priced.json.record.prices['check-in'].n, priced.json.record.prices['check-in'].by], [2.5, 'Lee']);
  assert.equal(R.scenarios(priced.json.record, 1).find((s) => s.id === 'check-in').cost.n, 2.5);
  const last = logOf(dir, f).at(-1);
  assert.deepEqual([last.seat, last.via, last.args], ['engineering', 'lead', { scenario: 'check-in', n: 2.5, why: 'It also needs undo.' }]);
  assert.equal((await op('history', null, 2, 'x')).status, 409, 'a decision is priced by its option');
  assert.equal((await op('check-in', 5, 2, 'x')).status, 400);
});

test('a new allowance needs a new basis', async (t) => {
  const { server, p, dir } = await world(t);
  const file = path.join(dir, '.playout', 'playout.json');
  const stored = readJson(file);
  const put = (allowance) => call(server, 'PUT', `/api/projects/${p}/files/playout.json`, { body: { text: JSON.stringify({ ...stored, allowance }) } });
  const why = /^playout\.json was not saved: the allowance changed, so it needs a new basis\. Say in "allowance\.basis" what the new number rests on\.$/;
  const before = fs.readFileSync(file, 'utf8');
  for (const basis of [stored.allowance.basis, 'The default. Change it to the biggest piece your team takes in one go.', '  ', undefined, 5]) {
    const refused = await put({ ...stored.allowance, n: 11, basis });
    assert.equal(refused.status, 400, String(basis));
    assert.match(refused.json.error, why);
  }
  const applied = await call(server, 'POST', `/api/projects/${p}/setup/apply`, { body: { changes: [{ file: 'playout.json', find: '"n": 10', replace: '"n": 11' }] } });
  assert.equal(applied.status, 400, applied.text);
  assert.match(applied.json.error, why);
  assert.equal(fs.readFileSync(file, 'utf8'), before);

  // The same number keeps its basis, and a new one takes its own.
  assert.equal((await put({ ...stored.allowance, by: 'Pia' })).status, 200);
  const saved = await put({ ...stored.allowance, n: 11, basis: 'The biggest piece we took last month.' });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.json.settings.allowance.n, 11);
});

test('a new project says its allowance is the default, and a save that leaves the allowance alone keeps that', async (t) => {
  useHome(t);
  const server = await serve(t);
  const added = (await call(server, 'POST', '/api/projects', { body: { name: 'Notes', kit: null } })).json;
  assert.equal(added.settings.allowance.default, true);
  const put = (settings) => call(server, 'PUT', `/api/projects/${added.id}/files/playout.json`, { body: { text: JSON.stringify(settings) } });
  const saved = await put({ ...added.settings, name: 'Shared notes' });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.json.settings.allowance.default, true);
  const moved = await put({ ...saved.json.settings, allowance: { ...saved.json.settings.allowance, n: 11 } });
  assert.equal(moved.status, 400, 'the default basis is no basis for another number');
  // A number someone chose is not the default: the flag goes with the save that changes it.
  const chosen = { ...saved.json.settings.allowance, n: 11, basis: 'The biggest piece we took last month.' };
  const flagged = await put({ ...saved.json.settings, allowance: chosen });
  assert.equal(flagged.status, 400);
  assert.match(flagged.json.error, /it is no longer the default\. Remove "default" from "allowance"\.$/);
  const { default: _, ...plain } = chosen;
  const set = await put({ ...saved.json.settings, allowance: plain });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.json.settings.allowance.default, undefined);
});

test('a folder for a new project is made when asked for, one level only', async (t) => {
  useHome(t);
  const server = await serve(t);
  const parent = tempDir(t);
  const dir = path.join(parent, 'grocery');
  const add = (body) => call(server, 'POST', '/api/projects', { body });

  const refused = await add({ name: 'Grocery', dir });
  assert.equal(refused.status, 400);
  assert.deepEqual(refused.json, { error: `There is no folder ${dir}.`, missing: true, folder: dir });
  assert.equal((await add({ name: 'Grocery', dir, create: true, kit: '../x' })).status, 400);
  assert.equal(fs.existsSync(dir), false, 'a refused request makes nothing');

  const deep = await add({ name: 'Deep', dir: path.join(parent, 'a', 'b'), create: true });
  assert.equal(deep.status, 400);
  assert.match(deep.json.error, /^There is no folder .*a to make it in\. Make that one first\.$/);
  assert.equal(fs.existsSync(path.join(parent, 'a')), false);

  const made = await add({ name: 'Grocery', dir, create: true });
  assert.equal(made.status, 200, made.text);
  assert.deepEqual([made.json.outcome, made.json.dir], ['created', dir]);
  assert.ok(fs.existsSync(path.join(dir, '.playout', 'playout.json')));

  const file = path.join(parent, 'notes.txt');
  fs.writeFileSync(file, 'x');
  const taken = await add({ name: 'File', dir: file, create: true });
  assert.equal(taken.status, 400);
  assert.equal(taken.json.missing, undefined);
});

test('a person cannot pick or add a component, or change a drawing by hand: only the agent that answers a comment does', async (t) => {
  const { server, base } = await world(t, { ready: true, deps: {
    layoutMeasure: async (_record, _project, layouts) => layouts.map(() => ({ states: 2, issues: [], notes: [] })),
  } });
  const before = (await call(server, 'GET', base)).json.record;
  const screen = before.stage.layout.screens[0];
  const part = before.stage.layout.parts[0].id;
  const op = (name, change) => call(server, 'POST', `${base}/op`, { body: { op: name, args: [change] } });
  const direct = [
    ['layoutStudio', { kind: 'library', screen: screen.id, component: 'bottom-sheet', value: true }],
    ['layoutStudio', { kind: 'component', part, platform: 'ios', save: 'feature', value: 'sdk' }],
    ['layoutStudio', { kind: 'component', part, platform: 'ios', save: 'app', value: 'sdk' }],
    ['layoutStudio', { kind: 'width', screen: screen.id, part, scope: 'all', value: 'fill' }],
    ['layoutStudio', { kind: 'reset', screen: screen.id, scope: 'all' }],
    ['layoutTrials', { kind: 'width', screen: screen.id, part, scope: 'all', value: 'fill' }],
  ];
  for (const [name, change] of direct) {
    const reply = await op(name, change);
    assert.equal(reply.status, 409, `${name} ${change.kind}: ${reply.text}`);
    assert.match(reply.json.error, /Drawings change by comment/);
  }
  const after = (await call(server, 'GET', base)).json;
  assert.deepEqual(after.record.stage.layout.screens, before.stage.layout.screens, 'no drawing changed');
  assert.equal(after.record.stage.layout.studio?.library, undefined);
  assert.equal(after.record.stage.layout.studio?.components, undefined);
  assert.equal(after.studioOptions, undefined, 'the feature no longer offers component options to pick from');
  // Measuring the drawings again is still a person's to ask for.
  const measured = await op('layoutStudio', { kind: 'check' });
  assert.equal(measured.status, 200, measured.text);
  assert.equal(measured.json.record.stage.layout.studio.check.states, 2);
});
