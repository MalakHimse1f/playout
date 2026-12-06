// The repository format through the web server (docs/REPOSITORY-FORMAT.md, PL-050): two writers on one throwaway
// repository, outside edits seen live, a fresh clone with an empty Playout home, and what Git is offered to track.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { parseDecision } from '../../src/core/backlog.js';
import { isTrackedProjectFile } from '../../src/core/project-files.js';
import { liveHttpPackage } from '../../src/server/live.js';
import { repositoryHttpPackage } from '../../src/server/repository.js';
import { localFeatureDir, readProject, readRecord } from '../../src/server/store.js';
import { commitSettings, prepareSettingsWrite } from '../../src/server/settings-log.js';
import { fakeSheets, tempDir, write } from '../server/helpers.js';
import { call, join, listen, serve, watching, world, VISITOR_ADDRESS } from './helpers.test.js';

const packages = [liveHttpPackage, repositoryHttpPackage];
const remote = VISITOR_ADDRESS;

const OPEN = (title) => `# D-01: ${title}\n\nStatus: Open\n\n## Question\n${title}?\n\n## Options\n- A: Weekly. One chart a week.\n- B: Monthly\n\nRecommendation: A. Coaches plan by week.\n\n## Answer\n`;
const BACKLOG = [
  '# Backlog', '', '## How this works', '',
  '- Status is one of Queued, In progress, Needs decision, Done, Installed, Deployed.',
  '- Done, Installed and Deployed are finished.',
  '- Custom answers: Choice Other with Own answer.',
  '', '| ID | Title | Type | Status |', '| --- | --- | --- | --- |',
  '| [SS-040](work/SS-040/) | Coach charts | Enhancement | Needs decision |',
  '| [SS-042](work/SS-042/) | Streak badge | Bug | Queued |', '',
].join('\n');
const backlogFiles = {
  'BACKLOG.md': BACKLOG,
  'work/SS-040/item.md': '# SS-040: Coach charts\n\nEnhancement\n',
  'work/SS-040/decisions/D-01.md': OPEN('Which chart first'),
  'work/SS-042/item.md': '# SS-042: Streak badge\n\nBug\n\n## Current behavior\n\nStreaks break.\n\n## Desired behavior\n\nThey reset at midnight.\n\n## Definition of done\n\nA streak survives midnight.\n',
};

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

test('desktop and phone each save; the other hears it; a write based on an older version is refused', async (t) => {
  const { server, p, dir } = await world(t, { share: true, files: backlogFiles, deps: { packages } });
  const phone = await join(server, { name: 'Mira', seat: 'product' });
  const desktop = listen(t, server, `?project=${p}`);
  const onPhone = listen(t, server, `?project=${p}`, { remote, cookie: phone });
  await Promise.all([desktop.opened, onPhone.opened]);

  const seen = (await call(server, 'GET', `/api/projects/${p}/backlog`, { remote, cookie: phone })).json;
  assert.deepEqual(seen.rows.map((r) => [r.id, r.status, r.decisions.map((d) => d.outcome)]), [['SS-040', 'Needs decision', ['open']], ['SS-042', 'Queued', []]]);
  const item = (await call(server, 'GET', `/api/projects/${p}/backlog/SS-040`)).json;
  const base = item.decisions[0].revision;

  // The phone answers first, in its own words; the desktop, still on the older version, is refused.
  const own = 'B\nwith the date each number was made';
  const answered = await call(server, 'POST', `/api/projects/${p}/backlog/SS-040/decisions/D-01`, { remote, cookie: phone, body: { base, choice: 'Other', own } });
  assert.equal(answered.status, 200, answered.text);
  assert.deepEqual(answered.json.status, { changed: true, from: 'Needs decision', to: 'Queued' });
  const late = await call(server, 'POST', `/api/projects/${p}/backlog/SS-040/decisions/D-01`, { body: { base, choice: 'A' } });
  assert.equal(late.status, 409);
  assert.equal(late.json.error, 'This changed. Review the latest version.');
  assert.equal(late.json.current.answer.own, own, 'the first answer is shown');
  assert.deepEqual(late.json.draft, { choice: 'A' }, 'the desktop keeps its unsaved answer');
  await desktop.until((events) => events.find((e) => e.event === 'backlog'), 'the desktop hears the phone');

  // The desktop moves the other item; the phone hears it. A status write from an older value is refused.
  const moved = await call(server, 'POST', `/api/projects/${p}/backlog/SS-042/status`, { body: { from: 'Queued', to: 'In progress' } });
  assert.equal(moved.status, 200, moved.text);
  await onPhone.until((events) => events.find((e) => e.event === 'backlog' && e.data.item === 'SS-042'), 'the phone hears the desktop');
  const stale = await call(server, 'POST', `/api/projects/${p}/backlog/SS-042/status`, { remote, cookie: phone, body: { from: 'Queued', to: 'Done' } });
  assert.equal(stale.status, 409);
  assert.match(stale.json.error, /^This changed\. Review the latest version\./);
  assert.match(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8'), /\| \[SS-042\]\(work\/SS-042\/\) \| Streak badge \| Bug \| In progress \|/);
});

test('an edit made outside Playout shows within two seconds, without a reload', async (t) => {
  const { server, p, dir } = await world(t, { files: backlogFiles, deps: { packages } });
  const stream = listen(t, server, `?project=${p}`);
  await stream.opened;
  const unchanged = path.join(dir, 'work/SS-042/item.md');
  await watching(stream, () => fs.writeFileSync(unchanged, fs.readFileSync(unchanged)), (events) => events.find((e) => e.event === 'backlog' && e.data.items.includes('SS-042')), 'the watcher');
  // Each change is told by what it changed: an item, or the backlog file itself (no item). A late copy of the warm-up
  // change can be told in the same event, so its item is left out before comparing.
  const own = (e) => String(e.data.items.filter((item) => item !== 'SS-042'));
  for (const [what, items, change] of [
    ['an agent edits a decision', ['SS-040'], () => fs.writeFileSync(path.join(dir, 'work/SS-040/decisions/D-01.md'), OPEN('Which chart first').replace('Status: Open', 'Status: Decided').concat('\nChoice: B\nDecided: 2026-12-04\n'))],
    ['an editor edits the backlog', [], () => fs.writeFileSync(path.join(dir, 'BACKLOG.md'), BACKLOG.replace('| Bug | Queued |', '| Bug | Done |'))],
    ['an agent adds an item folder', ['SS-043'], () => write(dir, { 'work/SS-043/item.md': '# SS-043: New\n\nBug\n' })],
  ]) {
    const before = stream.events.length;
    const started = Date.now();
    change();
    await stream.until((events) => events.slice(before).find((e) => e.event === 'backlog' && own(e) === String(items)), what);
    assert.ok(Date.now() - started < 2000, `${what}: seen in ${Date.now() - started} ms`);
  }
  const read = (await call(server, 'GET', `/api/projects/${p}/backlog`)).json;
  assert.deepEqual(read.rows.map((r) => [r.id, r.status, r.decisions.map((d) => d.outcome)]), [['SS-040', 'Needs decision', ['option']], ['SS-042', 'Done', []]]);
});

test('a code folder attached while the server runs is watched from then on: its backlog edits are told within two seconds', async (t) => {
  const { server, p, dir } = await world(t, { files: backlogFiles, deps: { packages } });
  const stream = listen(t, server, `?project=${p}`);
  await stream.opened;
  // Attaching is noticed by the watcher on .playout: wait until it is live.
  const notes = path.join(dir, '.playout', 'PROJECT.md');
  await watching(stream, () => fs.appendFileSync(notes, '\nEdited in an editor.\n'), (events) => events.find((e) => e.event === 'project'), 'the watcher');
  const api = path.join(tempDir(t), 'api');
  write(api, { 'BACKLOG.md': BACKLOG, 'work/SS-040/item.md': '# SS-040: Coach charts\n\nEnhancement\n' });
  const project = readProject(dir);
  const { repo: _, ...rest } = project.settings;
  const next = { ...rest, folders: [...project.folders.map((f) => ({ label: f.label, path: f.dir })), { label: 'api', path: api }] };
  commitSettings(dir, prepareSettingsWrite(dir), new Map([['playout.json', `${JSON.stringify(next, null, 2)}\n`]]), { who: { by: 'Lane', seat: 'lead', at: new Date().toISOString() }, via: 'file' });
  const apiItem = path.join(api, 'work/SS-040/item.md');
  await watching(stream, () => fs.writeFileSync(apiItem, fs.readFileSync(apiItem)), (events) => events.find((e) => e.event === 'backlog' && e.data.repo === 'api'), 'the new folder\'s watcher');
  const before = stream.events.length;
  const started = Date.now();
  // Told with no item; a late copy of the warm-up change can add SS-040 to the same event.
  fs.writeFileSync(path.join(api, 'BACKLOG.md'), BACKLOG.replace('| Bug | Queued |', '| Bug | Done |'));
  const told = await stream.until((events) => events.slice(before).find((e) => e.event === 'backlog' && e.data.repo === 'api' && e.data.items.every((item) => item === 'SS-040')), 'the new folder\'s backlog');
  assert.ok(Date.now() - started < 2000, `seen in ${Date.now() - started} ms`);
  assert.equal(told.data.project, p);
});

/** Every file Git would commit under .playout/, and their text. */
function trackedSet(dir) {
  return git(dir, 'ls-files').trim().split('\n').filter((f) => f.startsWith('.playout/'))
    .map((f) => ({ file: f.slice('.playout/'.length), text: fs.readFileSync(path.join(dir, f), 'utf8') }));
}

test('a project committed by the contract and cloned to a Mac with an empty Playout home restores as it was', async (t) => {
  const { server, p, f, dir } = await world(t, { ready: true, files: backlogFiles, deps: { packages } });
  // Local-only material a run leaves: raw replies, screenshots, a draft, a request ledger, historical build output.
  write(path.join(dir, '.playout'), {
    [`features/${f}/replies/stage-1.txt`]: `raw reply from ${dir}`, [`features/${f}/build-shots/home.png`]: 'png',
    [`features/${f}/out/builds.json`]: JSON.stringify({ reply: `built in ${dir}` }), 'profile/interview-draft.json': '{}',
    'playbook-invites.json': JSON.stringify({ token: 'sk-abcdefghijklmnopqrstu' }),
  });
  const offer = await call(server, 'GET', `/api/projects/${p}/tracking`);
  assert.equal(offer.status, 200, offer.text);
  assert.deepEqual(offer.json.files.map((x) => [x.file, x.present]), [['.playout/.gitignore', false], ['.playout/.gitattributes', false]], 'shown, not written');
  assert.equal(fs.existsSync(path.join(dir, '.playout', '.gitignore')), false);
  assert.equal((await call(server, 'POST', `/api/projects/${p}/tracking`, { body: {} })).status, 400, 'nothing without consent');
  const accepted = await call(server, 'POST', `/api/projects/${p}/tracking`, { body: { consent: true } });
  assert.deepEqual(accepted.json.files.map((x) => x.same), [true, true]);

  const original = readRecord(dir, f);
  const spec = fs.readFileSync(path.join(dir, '.playout', 'features', f, 'out', 'spec.md'), 'utf8');
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'throwaway');

  // Nothing sensitive in the tracked set: no machine paths, no keys, no raw replies or screenshots, no local files.
  const tracked = trackedSet(dir);
  assert.ok(tracked.some((x) => x.file === `features/${f}/record.json`) && tracked.some((x) => x.file === `features/${f}/out/spec.md`));
  for (const { file, text } of tracked) {
    assert.ok(isTrackedProjectFile(file), `${file} is not a file the format tracks`);
    for (const where of [dir, os.homedir(), process.env.PLAYOUT_HOME]) assert.ok(!text.includes(where), `${file} names ${where}`);
    assert.doesNotMatch(text, /sk-[\w-]{16,}|-----BEGIN [^-]*PRIVATE KEY-----|Bearer \S+/, file);
  }
  await server.close();

  // A new Mac: a clone somewhere else, and a Playout home with nothing in it.
  const clone = path.join(tempDir(t), 'clone');
  git(path.dirname(clone), 'clone', '-q', dir, clone);
  const firstHome = process.env.PLAYOUT_HOME;
  process.env.PLAYOUT_HOME = tempDir(t);
  try {
    assert.deepEqual(fs.readdirSync(process.env.PLAYOUT_HOME), []);
    fs.rmSync(path.join(clone, '.playout', 'features', f, 'out', 'spec.md')); // a regenerable output to be rebuilt
    // The same stand-in drawing as the first Mac: the restore draws every picture again to check it against the record.
    const fresh = await serve(t, { deps: { packages, sheets: fakeSheets(), runAgent: () => { throw new Error('no agent runs on a restore'); } } });
    const added = await call(fresh, 'POST', '/api/projects', { body: { name: 'Clone', dir: clone } });
    assert.equal(added.status, 200, added.text);
    assert.equal(added.json.outcome, 'opened an existing project');
    assert.deepEqual(added.json.rebuilt, [f]);
    assert.deepEqual(added.json.absent, [], 'nothing local-only is missing for a project whose folder is itself');
    const id = added.json.id;
    const restored = (await call(fresh, 'GET', `/api/projects/${id}/features/${f}`)).json.record;
    for (const key of ['brief', 'stage', 'facts', 'choices', 'own', 'slice', 'thin', 'prices', 'orders', 'comments', 'runs']) {
      assert.deepEqual(restored[key], original[key], `${key} reads the same`);
    }
    assert.equal(fs.readFileSync(path.join(clone, '.playout', 'features', f, 'out', 'spec.md'), 'utf8'), spec, 'rebuilt as it was');
    const backlog = (await call(fresh, 'GET', `/api/projects/${id}/backlog`)).json;
    assert.deepEqual(backlog.rows.map((r) => r.id), ['SS-040', 'SS-042']);
    assert.equal(git(clone, 'status', '--porcelain', '--', '.playout').trim(), '', 'opening the clone changes no tracked file');
  } finally {
    process.env.PLAYOUT_HOME = firstHome;
  }
});

test('a clone whose folder was attached by a full path elsewhere reports it as absent, not as an error', async (t) => {
  const far = path.join(tempDir(t, 'far-'), 'nested', 'api'); // neither inside the project nor beside it
  fs.mkdirSync(far, { recursive: true });
  const { server, p, dir } = await world(t, { over: { repo: undefined, folders: [{ label: 'app', path: '.' }, { label: 'API', path: far }] }, deps: { packages } });
  const first = (await call(server, 'GET', `/api/projects/${p}`)).json;
  assert.deepEqual(first.folders.map((x) => [x.label, x.found]), [['app', true], ['API', true]]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, '.playout', 'playout.json'), 'utf8')).folders, [{ label: 'app', path: '.' }, { label: 'API' }]);
  fs.rmSync(path.join(dir, '.playout', 'local.json'));
  const detached = (await call(server, 'GET', `/api/projects/${p}`)).json;
  assert.deepEqual(detached.absent.map((x) => x.label), ['API']);
  assert.deepEqual(detached.folders.map((x) => x.label), ['app']);
  // Settings still save while the folder waits to be attached again, and attaching it puts its path back in local.json.
  const saved = await call(server, 'PUT', `/api/projects/${p}/files/playout.json`, { body: { text: JSON.stringify({ ...detached.settings, name: 'Renamed' }) } });
  assert.equal(saved.status, 200, saved.text);
  const settings = { ...saved.json.settings, folders: [{ label: 'app', path: '.' }, { label: 'API', path: far }] };
  const attached = await call(server, 'PUT', `/api/projects/${p}/files/playout.json`, { body: { text: JSON.stringify(settings) } });
  assert.equal(attached.status, 200, attached.text);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, '.playout', 'local.json'), 'utf8')).folders, { API: far });
  assert.ok(!fs.readFileSync(path.join(dir, '.playout', 'playout.json'), 'utf8').includes(far));
});

test('historical outputs: new ones go under $PLAYOUT_HOME, older ones stay in the repository and are still read', async (t) => {
  const { server, p, f, dir, base } = await world(t, { ready: true });
  const kept = path.join(dir, '.playout', 'features', f);
  // What an older Playout left in the repository: never moved, never deleted.
  write(kept, { 'review.json': '{"old":true}', 'out/builds.json': '[{"old":true}]', 'shots/old.png': 'old' });
  write(localFeatureDir(dir, f), { 'shots/new.png': 'new', 'replies/facts.txt': 'raw' });
  const files = (await call(server, 'GET', base)).json.files;
  for (const name of ['review.json', 'out/builds.json', 'shots/old.png', 'shots/new.png']) assert.ok(files.includes(name), name);
  assert.equal((await call(server, 'GET', `/files/${p}/${f}/shots/old.png`)).text, 'old');
  assert.equal((await call(server, 'GET', `/files/${p}/${f}/shots/new.png`)).text, 'new');
  assert.equal((await call(server, 'GET', `/files/${p}/${f}/review.json`)).text, '{"old":true}');
  // A newer copy under $PLAYOUT_HOME wins; the old one is still there.
  write(localFeatureDir(dir, f), { 'review.json': '{"new":true}' });
  assert.equal((await call(server, 'GET', `/files/${p}/${f}/review.json`)).text, '{"new":true}');
  assert.equal(fs.readFileSync(path.join(kept, 'review.json'), 'utf8'), '{"old":true}');
  assert.equal(fs.readFileSync(path.join(kept, 'shots', 'old.png'), 'utf8'), 'old');
});

test('a settings file is read with its revision, the SHA-256 of its bytes, and a write without it, or based on an older one, is refused', async (t) => {
  const { server, p, dir } = await world(t);
  const file = path.join(dir, '.playout', 'PROJECT.md');
  const sha = (text) => createHash('sha256').update(text).digest('hex');
  const read = (await call(server, 'GET', `/api/projects/${p}`)).json;
  assert.equal(read.revisions['PROJECT.md'], sha(fs.readFileSync(file)));

  const before = fs.readFileSync(file, 'utf8');
  const blind = await call(server, 'PUT', `/api/projects/${p}/files/PROJECT.md`, { body: { text: 'Mine.\n' }, noBase: true });
  assert.equal(blind.status, 400, blind.text);
  assert.equal(blind.json.reason, 'no-base');
  assert.equal((await call(server, 'PUT', `/api/projects/${p}/files/templates/ours.md`, { body: { text: '# {{title}}\n' }, noBase: true })).status, 400);
  assert.equal(fs.readFileSync(file, 'utf8'), before);

  // An editor changes only the line endings: the text reads the same, the bytes do not.
  fs.writeFileSync(file, before.replace(/\n/g, '\r\n'));
  const stale = await call(server, 'PUT', `/api/projects/${p}/files/PROJECT.md`, { body: { text: 'Mine.\n', base: read.revisions['PROJECT.md'] } });
  assert.equal(stale.status, 409, stale.text);
  assert.equal(stale.json.reason, 'stale');
  assert.equal(fs.readFileSync(file, 'utf8'), before.replace(/\n/g, '\r\n'), 'the newer file is kept');

  const fresh = (await call(server, 'GET', `/api/projects/${p}`)).json.revisions['PROJECT.md'];
  const saved = await call(server, 'PUT', `/api/projects/${p}/files/PROJECT.md`, { body: { text: 'Mine.\n', base: fresh } });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(fs.readFileSync(file, 'utf8'), 'Mine.\n');
  assert.equal(saved.json.revisions['PROJECT.md'], sha('Mine.\n'));
});

test('a feature edit with no revision is refused and leaves an outside edit; a comment, which overwrites nothing, needs none', async (t) => {
  const { server, p, f, dir, base } = await world(t, { ready: true });
  const file = path.join(dir, '.playout', 'features', f, 'record.json');
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  const [decision] = Object.keys(record.choices);
  const option = record.stage.decisions.decisions.find((d) => d.id === decision).options.find((o) => o.id !== record.choices[decision].option).id;
  fs.writeFileSync(file, `${JSON.stringify({ ...record, brief: { ...record.brief, text: 'Edited outside.' } }, null, 2)}\n`);
  const outside = fs.readFileSync(file, 'utf8');
  const blind = await call(server, 'POST', `${base}/op`, { body: { op: 'choose', args: [decision, option] }, noBase: true });
  assert.equal(blind.status, 400, blind.text);
  assert.equal(blind.json.reason, 'no-base');
  assert.equal(fs.readFileSync(file, 'utf8'), outside, 'the outside edit stays');
  const comment = await call(server, 'POST', `${base}/op`, { body: { op: 'comment', args: [{ on: { kind: 'decision', ref: decision }, kind: 'scope', text: 'A thought.' }] }, noBase: true });
  assert.equal(comment.status, 200, comment.text);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).brief.text, 'Edited outside.');
});

test('a record of the wrong shape (choices as a list) reads as a conflict with its problem, and every write to it is refused', async (t) => {
  const { server, f, dir, base } = await world(t, { ready: true });
  const file = path.join(dir, '.playout', 'features', f, 'record.json');
  const fine = (await call(server, 'GET', base)).json.revision;
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/"choices": \{[\s\S]*?\n  \},\n/, '"choices": [],\n'));
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).choices, []);
  const outside = fs.readFileSync(file, 'utf8');
  const read = await call(server, 'GET', base);
  assert.equal(read.status, 409, read.json?.error);
  assert.equal(read.json.reason, 'invalid');
  assert.match(read.json.error, /choices/);
  const write = await call(server, 'POST', `${base}/op`, { body: { op: 'setTargets', args: [['iphone']], base: fine } });
  assert.equal(write.status, 409, write.json?.error);
  assert.equal(fs.readFileSync(file, 'utf8'), outside, 'nothing written');
});

test('a decision a linked D-NN answers: each edit returns the revision of the bytes written, and a note on it is refused (PL-106)', async (t) => {
  const { server, f, dir, base } = await world(t, { ready: true, files: backlogFiles, deps: { packages } });
  const file = path.join(dir, '.playout', 'features', f, 'record.json');
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  const label = readProject(dir).folders[0].label;
  const [decision] = Object.keys(record.choices);
  const options = record.stage.decisions.decisions.find((d) => d.id === decision).options.map((o) => o.id);
  const { [decision]: _, ...choices } = record.choices;
  const decisions = record.stage.decisions.decisions.map((d) => (d.id === decision ? { ...d, link: { repo: label, item: 'SS-040', decision: 'D-01', authority: 'backlog', options: { A: options[0], B: options[1] } } } : d));
  fs.writeFileSync(file, `${JSON.stringify({ ...record, choices, stage: { ...record.stage, decisions: { ...record.stage.decisions, decisions } } }, null, 2)}\n`);
  fs.writeFileSync(path.join(dir, 'work/SS-040/decisions/D-01.md'), OPEN('Which chart first').replace('Status: Open', 'Status: Decided').concat('Choice: B\nDecided: 2026-12-05\n'));
  const read = await call(server, 'GET', base);
  assert.equal(read.json.record.choices[decision].option, options[1]);
  const first = await call(server, 'POST', `${base}/op`, { body: { op: 'setTargets', args: [['iphone']], base: read.json.revision } });
  assert.equal(first.status, 200, first.text);
  assert.equal(first.json.revision, createHash('sha256').update(fs.readFileSync(file)).digest('hex'), 'the revision of the bytes written');
  assert.equal(first.json.record.choices[decision].option, options[1], 'still answered by the file');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).choices[decision], undefined, 'never written');
  const second = await call(server, 'POST', `${base}/op`, { body: { op: 'comment', args: [{ on: { kind: 'decision', ref: decision }, kind: 'scope', text: 'A thought.' }], base: first.json.revision } });
  assert.equal(second.status, 200, second.text);
  const note = await call(server, 'POST', `${base}/op`, { body: { op: 'noteChoice', args: [decision, 'Only coaches'], base: second.json.revision } });
  assert.equal(note.status, 409, note.text);
  assert.match(note.json.error, /answered in SS-040 D-01\. Change its note there/);
});

test('a decision Playout answers keeps its read-only D-NN view current on every save, and leaves a Queued item\'s status as it is (PL-107)', async (t) => {
  const { server, f, dir, base } = await world(t, { ready: true, files: backlogFiles, deps: { packages } });
  const file = path.join(dir, '.playout', 'features', f, 'record.json');
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  const label = readProject(dir).folders[0].label;
  const [decision, other] = Object.keys(record.choices);
  const options = record.stage.decisions.decisions.find((d) => d.id === decision).options.map((o) => o.id);
  const { [decision]: _, ...choices } = record.choices;
  const link = { [decision]: { repo: label, item: 'SS-042', decision: 'D-01', authority: 'record' }, [other]: { repo: label, item: 'SS-040', decision: 'D-01', authority: 'record' } };
  const decisions = record.stage.decisions.decisions.map((d) => (link[d.id] ? { ...d, link: link[d.id] } : d));
  fs.writeFileSync(file, `${JSON.stringify({ ...record, choices, stage: { ...record.stage, decisions: { ...record.stage.decisions, decisions } } }, null, 2)}\n`);
  const view = path.join(dir, 'work/SS-042/decisions/D-01.md');
  const backlogOf = () => fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8');
  const shown = () => { const text = fs.readFileSync(view, 'utf8'); return { text, ...parseDecision(text, 'D-01.md', { customAnswers: true }) }; };
  const backlogFile = fs.readFileSync(path.join(dir, 'work/SS-040/decisions/D-01.md'), 'utf8');
  // Read first each time: an answer in own words is priced by an agent run that saves the record too.
  const op = async (name, args, extra = {}) => {
    const reply = await call(server, 'POST', `${base}/op`, { body: { op: name, args, base: (await call(server, 'GET', base)).json.revision, ...extra } });
    assert.equal(reply.status, 200, reply.text);
  };

  // Any save writes the view of the open question, marked read only. A Queued item waits on no question: its status stays (PL-168).
  await op('setTargets', [['iphone']]);
  let d = shown();
  assert.equal(d.outcome, 'open', d.problems.join('; '));
  assert.match(d.text, /^# D-01: .+\n\nAuthority: record\nStatus: Open\n\n## Question\n/);
  assert.equal(d.options.length, options.length);
  const item = (await call(server, 'GET', `/api/projects/${(await call(server, 'GET', '/api/projects')).json[0].id}/backlog/SS-042`)).json;
  const listed = item.decisions.find((x) => x.id === 'D-01');
  assert.deepEqual([listed.authority, listed.conflict, listed.own], ['record', null, true], 'Playout\'s own write, not an outside edit');

  // Chosen through the phone's idempotent path: Decided with that option's letter.
  await op('choose', [decision, options[1]], { requestId: 'pl-107-choose' });
  d = shown();
  assert.deepEqual([d.status, d.outcome, d.answer.choice], ['Decided', 'option', 'B']);
  assert.match(d.answer.decided, /^\d{4}-\d{2}-\d{2}$/);

  // Own words, then taking them back: the view follows.
  await op('writeOwn', [decision, 'Keep both.\nWeekly first.']);
  d = shown();
  assert.deepEqual([d.outcome, d.answer.choice, d.answer.own], ['own', 'Other', 'Keep both.\nWeekly first.']);
  await op('clearOwn', [decision]);
  assert.equal(shown().outcome, 'open');

  // Restoring the point where B was chosen brings the answer back.
  const lines = fs.readFileSync(path.join(dir, '.playout', 'features', f, 'log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  await op('restore', [lines.findLastIndex((l) => l.op === 'choose' && l.args?.decision === decision)]);
  assert.deepEqual([shown().outcome, shown().answer.choice], ['option', 'B']);

  // A D-NN the backlog answers (not marked as Playout's view) is never written, whatever the link says.
  assert.equal(fs.readFileSync(path.join(dir, 'work/SS-040/decisions/D-01.md'), 'utf8'), backlogFile);
  assert.equal(backlogOf(), BACKLOG, 'BACKLOG.md is never written');
});

test('a decision is linked to a D-NN of the feature\'s item and unlinked through the API, from the revision on screen (PL-109)', async (t) => {
  const { server, f, dir, base } = await world(t, { ready: true, files: backlogFiles, deps: { packages } });
  const file = path.join(dir, '.playout', 'features', f, 'record.json');
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  const label = readProject(dir).folders[0].label;
  const decision = record.stage.decisions.decisions.find((d) => !record.choices[d.id]) ?? record.stage.decisions.decisions[0];
  delete record.choices[decision.id];
  fs.writeFileSync(file, `${JSON.stringify({ ...record, link: { repo: label, item: 'SS-040' } }, null, 2)}\n`);
  const route = `${base}/decisions/${encodeURIComponent(decision.id)}/link`;
  const read = await call(server, 'GET', base);
  assert.equal((await call(server, 'PUT', route, { body: { decision: 'D-01' } })).status, 400, 'a link names the revision it was based on');
  const linked = await call(server, 'PUT', route, { body: { base: read.json.revision, decision: 'D-01' } });
  assert.equal(linked.status, 200, linked.text);
  assert.deepEqual(linked.json.record.stage.decisions.decisions.find((d) => d.id === decision.id).link, { repo: label, item: 'SS-040', decision: 'D-01', authority: 'backlog', options: {} });
  assert.equal(linked.json.revision, createHash('sha256').update(fs.readFileSync(file)).digest('hex'));
  assert.equal((await call(server, 'PUT', route, { body: { base: read.json.revision, decision: null } })).status, 409, 'an older revision is refused');
  const unlinked = await call(server, 'PUT', route, { body: { base: linked.json.revision, decision: null } });
  assert.equal(unlinked.status, 200, unlinked.text);
  assert.equal(unlinked.json.record.stage.decisions.decisions.find((d) => d.id === decision.id).link, undefined);
});
