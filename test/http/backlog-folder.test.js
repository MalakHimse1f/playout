// PL-215: Make a backlog shows where the backlog is saved. A project with no code folder (it lives in Playout's home)
// is offered ~/Projects/<slug>, which the owner may change; nothing is made until Write backlog, which makes the folder
// with Git, BACKLOG.md and work/<ID>/, and links it as the project's code folder. A folder with files is used only
// after a yes. A project with a code folder shows it and writes there. Paths are checked: full, the person's own, not
// Playout's home, no link out. Visitors see the folder's name only and cannot choose it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { missingForm, parseBacklog } from '../../src/core/backlog.js';
import { conceptsHttpPackage } from '../../src/server/concepts.js';
import { repositoryHttpPackage } from '../../src/server/repository.js';
import { addProject, playoutHome, readProject } from '../../src/server/store.js';
import { tempDir } from '../server/helpers.js';
import { VISITOR_ADDRESS, call, finished, join, world } from './helpers.test.js';

const post = (server, url, body = {}, options = {}) => call(server, 'POST', url, { body, ...options });
const tokens = JSON.parse(fs.readFileSync(new URL('../core/fixtures/visual-directions.json', import.meta.url))).options[0].tokens;
const screens = [{ id: 'ledger', title: 'Ledger' }];
const concept = (name) => ({ name, pitch: `${name}.`, wedge: 'Paycheck runway', direction: { name: `${name} look`, tokens }, screens });
const scenario = { name: 'Ending balance today', given: ['a ledger with rent of $1,000'], when: ['I open the ledger'], then: ['the balance reads $1,240.00'] };
const script = {
  scout: { markdown: '## Competitors\n\nYNAB.', sources: [], questions: [] },
  concepts: { assumptions: [], concepts: [concept('Runway'), concept('Daybook')] },
  draw: { screens: [{ id: 'ledger', html: '<html><head></head><body><h1 data-el="balance-today">$1,240.00</h1></body></html>' }], spec: '## Ledger\n\n### balance-today\nEnding balance today, $1,240.00.' },
  backlog: { items: [{ title: 'See the daily ledger with balances', screens: ['ledger'], elements: ['balance-today'], behavior: 'A person sees today\'s balance.', ui: 'The Ledger screen.', scenarios: [scenario], size: '1 day' }] },
};

/** os.homedir() for the test: a temp folder, so ~/Projects is one of the test's own. */
function fakeHome(t) {
  const home = tempDir(t, 'playout-person-');
  const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  t.after(() => { for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
  return home;
}

/** A server with a folderless project "Cash Ledger" whose concept 1 has a finished backlog proposal. */
async function folderless(t, { opened = [] } = {}) {
  const home = fakeHome(t);
  const w = await world(t, { share: true, script, over: { repo: null, kit: null }, deps: { packages: [conceptsHttpPackage, repositoryHttpPackage], openFolder: (cmd, args) => { opened.push([cmd, ...args]); return {}; } } });
  const project = addProject(null, { name: 'Cash Ledger', kit: null });
  const p = (await call(w.server, 'GET', '/api/projects')).json.find((x) => x.name === 'Cash Ledger').id;
  const made = await post(w.server, `/api/projects/${p}/features`, { brief: 'A personal finance app', size: 'concept', concept: { depth: 'shallow', market: false, primary: 'iphone/portrait' } });
  assert.equal(made.status, 200, made.text);
  const base = `/api/projects/${p}/features/${made.json.record.id}`;
  const auto = await finished(w.server, (await post(w.server, `${base}/autopilot`)).json.job.id);
  assert.equal(auto.state, 'done', auto.error);
  const job = await finished(w.server, (await post(w.server, `${base}/concepts/1/backlog`)).json.job.id);
  assert.equal(job.state, 'done', job.error);
  return { ...w, home, project, p, base, job, opened };
}

/** A file of the folderless project's concept 1, where Playout keeps it. */
function conceptFile(w, ...parts) {
  const features = path.join(w.project.dir, '.playout', 'features');
  const [feature] = fs.readdirSync(features);
  return path.join(features, feature, 'autopilot', 'concepts', '1', ...parts);
}

const write = (w, body = {}, options) => post(w.server, `${w.base}/concepts/1/backlog/write`, { job: w.job.id, picked: [0], ...body }, options);
const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });

test('PL-215: a folderless project is shown ~/Projects/<slug> before writing, and Write backlog makes it with Git, BACKLOG.md and work/ and links it', async (t) => {
  const w = await folderless(t);
  const proposed = path.join(w.home, 'Projects', 'cash-ledger');
  const shown = await call(w.server, 'GET', `/api/projects/${w.p}/backlog-folder`);
  assert.equal(shown.status, 200, shown.text);
  assert.deepEqual(shown.json, { path: proposed, linked: false, exists: false, empty: true });
  assert.equal(fs.existsSync(path.join(w.home, 'Projects')), false, 'nothing is made while the path is shown');

  const missing = await write(w);
  assert.equal(missing.status, 400, 'a folderless project names its folder on write');
  const wrote = await write(w, { folder: proposed });
  assert.equal(wrote.status, 200, wrote.text);
  assert.equal(wrote.json.dir, proposed);
  assert.deepEqual(wrote.json.setUp, { created: true, moved: [] });
  assert.equal(git(proposed, 'rev-parse', '--show-toplevel').trim().toLowerCase(), proposed.split(path.sep).join('/').toLowerCase(), 'a Git repository of its own');
  const backlog = parseBacklog(fs.readFileSync(path.join(proposed, 'BACKLOG.md'), 'utf8'));
  assert.deepEqual(backlog.problems, []);
  assert.deepEqual(backlog.rows.map((r) => [r.id, r.status]), [[wrote.json.items[0].id, 'Queued']]);
  const item = fs.readFileSync(path.join(proposed, 'work', wrote.json.items[0].id, 'item.md'), 'utf8');
  assert.deepEqual(missingForm('Enhancement', item, ['item.md', 'wireframe.html']), []);
  assert.ok(!item.includes(playoutHome()) && !item.replace(/\]\(\.\.\/\.\.\/docs\/[^)]+\)/g, '').includes('..'), 'no path of this machine goes into the repository, only links to the spec copy beside it');
  // A place to work: the concept's spec and screens are copied into the folder, and the item names them there.
  const specLine = item.match(/From the concept Runway, spec `([^`]+)`/);
  assert.ok(specLine, item);
  assert.equal(specLine[1], 'docs/runway/spec.md');
  assert.equal(fs.readFileSync(path.join(proposed, ...specLine[1].split('/')), 'utf8'), fs.readFileSync(conceptFile(w, 'spec.md'), 'utf8'));
  assert.match(item, /screens `docs\/runway\/screens\/`/);
  assert.equal(fs.readFileSync(path.join(proposed, 'docs', 'runway', 'screens', 'ledger.html'), 'utf8'), fs.readFileSync(conceptFile(w, 'screens', 'ledger.html'), 'utf8'));

  // The project now opens that folder, under the label its backlog went by, and the folder is shown read only.
  const project = readProject(w.project.dir);
  assert.deepEqual(project.folders.map((f) => [f.label, f.dir]), [['cash-ledger', proposed]]);
  assert.doesNotMatch(fs.readFileSync(path.join(w.project.dir, '.playout', 'playout.json'), 'utf8'), /Projects/, 'the full path is this machine\'s: local.json, not playout.json');
  assert.deepEqual((await call(w.server, 'GET', `/api/projects/${w.p}/backlog-folder`)).json, { path: proposed, linked: true, exists: true, empty: false });
  const read = await call(w.server, 'GET', `/api/projects/${w.p}/backlog`);
  assert.equal(read.status, 200, read.text);
  assert.deepEqual(read.json.rows.map((r) => r.id), [wrote.json.items[0].id], 'the project page reads the backlog from the new folder');

  // A second proposal writes there too; a folder it names is not used.
  const proposing = await post(w.server, `${w.base}/concepts/1/backlog`);
  assert.equal(proposing.status, 200, proposing.text);
  const again = await finished(w.server, proposing.json.job.id);
  const second = await post(w.server, `${w.base}/concepts/1/backlog/write`, { job: again.id, picked: [0], folder: path.join(w.home, 'Elsewhere') });
  assert.equal(second.status, 200, second.text);
  assert.equal(second.json.dir, proposed);
  assert.equal(fs.existsSync(path.join(w.home, 'Elsewhere')), false);
  assert.equal(parseBacklog(fs.readFileSync(path.join(proposed, 'BACKLOG.md'), 'utf8')).rows.length, 2);
  // The same spec is not copied twice; a spec that changed since goes beside it, never over it.
  assert.deepEqual(fs.readdirSync(path.join(proposed, 'docs')), ['runway']);
  fs.appendFileSync(conceptFile(w, 'spec.md'), '\nChanged.\n');
  const third = await finished(w.server, (await post(w.server, `${w.base}/concepts/1/backlog`)).json.job.id);
  const changed = await post(w.server, `${w.base}/concepts/1/backlog/write`, { job: third.id, picked: [0] });
  assert.equal(changed.status, 200, changed.text);
  assert.deepEqual(fs.readdirSync(path.join(proposed, 'docs')).sort(), ['runway', 'runway-2']);
  assert.doesNotMatch(fs.readFileSync(path.join(proposed, 'docs', 'runway', 'spec.md'), 'utf8'), /Changed/);
  assert.match(fs.readFileSync(path.join(proposed, 'work', changed.json.items[0].id, 'item.md'), 'utf8'), /spec `docs\/runway-2\/spec\.md`/);

  // Open folder opens it in the file manager, for the owner only.
  const open = await post(w.server, `/api/projects/${w.p}/backlog-folder/open`);
  assert.equal(open.status, 200, open.text);
  assert.equal(w.opened.length, 1);
  assert.equal(w.opened[0].at(-1), proposed);
});

test('PL-215: a folder that has files is used only after a yes, and never has a file overwritten', async (t) => {
  const w = await folderless(t);
  const chosen = path.join(w.home, 'code', 'ledger');
  fs.mkdirSync(path.join(chosen, 'work'), { recursive: true });
  fs.writeFileSync(path.join(chosen, 'README.md'), 'mine\n');
  const asked = await write(w, { folder: chosen });
  assert.equal(asked.status, 409);
  assert.equal(asked.json.reason, 'not-empty');
  assert.equal(asked.json.folder, chosen);
  assert.deepEqual(fs.readdirSync(chosen).sort(), ['README.md', 'work'], 'cancelled: nothing is written');
  assert.deepEqual(readProject(w.project.dir).folders, [], 'and nothing is linked');

  const yes = await write(w, { folder: chosen, confirm: true });
  assert.equal(yes.status, 200, yes.text);
  assert.deepEqual(yes.json.setUp, { created: false, moved: [] });
  assert.equal(fs.readFileSync(path.join(chosen, 'README.md'), 'utf8'), 'mine\n');
  assert.ok(fs.existsSync(path.join(chosen, '.git')) && fs.existsSync(path.join(chosen, 'BACKLOG.md')));
  assert.deepEqual(readProject(w.project.dir).folders.map((f) => f.dir), [chosen]);
});

test('PL-215: a path that is not a full path of the person\'s own, or that leads through a link, is refused and nothing is made', async (t) => {
  const w = await folderless(t);
  const outside = tempDir(t, 'playout-outside-');
  fs.symlinkSync(outside, path.join(w.home, 'linked'), 'junction');
  fs.mkdirSync(path.join(w.home, 'real'));
  fs.symlinkSync(outside, path.join(w.home, 'real', 'hop'), 'junction');
  const system = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'playout-test') : '/etc/playout-test';
  const refused = [
    ['Projects/ledger', /not a full path/],
    [path.join(playoutHome(), 'ledger'), /Playout's own files/],
    [w.home, /home folder/],
    [path.parse(w.home).root, /top of a disk/],
    [system, /system folder/],
    [path.join(w.home, 'linked'), /is a link/],
    [path.join(w.home, 'linked', 'ledger'), /link/],
    [path.join(w.home, 'real', 'hop', 'ledger'), /link/],
  ];
  for (const [folder, why] of refused) {
    const res = await write(w, { folder, confirm: true });
    assert.equal(res.status, 400, `${folder}: ${res.text}`);
    assert.match(res.json.error, why, folder);
  }
  assert.deepEqual(fs.readdirSync(outside), [], 'nothing is written through a link');
  assert.equal(fs.existsSync(system), false);
  assert.deepEqual(readProject(w.project.dir).folders, []);

  // A work/ inside a confirmed folder that leads out is never written through.
  const chosen = path.join(w.home, 'Projects', 'ledger');
  fs.mkdirSync(chosen, { recursive: true });
  fs.symlinkSync(outside, path.join(chosen, 'work'), 'junction');
  const res = await write(w, { folder: chosen, confirm: true });
  assert.equal(res.status, 400, res.text);
  assert.deepEqual(fs.readdirSync(outside), []);
  // Refused up front: the folder gets no Git and is not linked, so the next try still asks where.
  assert.deepEqual(fs.readdirSync(chosen), ['work']);
  assert.deepEqual(readProject(w.project.dir).folders, []);
});

test('PL-215: a folder whose BACKLOG.md cannot be added to is refused before Git or a link is set up', async (t) => {
  const w = await folderless(t);
  const chosen = path.join(w.home, 'Projects', 'ledger');
  fs.mkdirSync(chosen, { recursive: true });
  fs.writeFileSync(path.join(chosen, 'BACKLOG.md'), 'not a backlog\n');
  const res = await write(w, { folder: chosen, confirm: true });
  assert.equal(res.status, 409, res.text);
  assert.deepEqual(fs.readdirSync(chosen), ['BACKLOG.md']);
  assert.deepEqual(readProject(w.project.dir).folders, []);
});

test('PL-215: an earlier backlog Playout kept is never split from the folder\'s own: such a folder is refused and nothing moves', async (t) => {
  const w = await folderless(t);
  const own = w.project.dir;
  fs.writeFileSync(path.join(own, 'BACKLOG.md'), '# Cash Ledger backlog\n\n## Items\n\n| ID | Title | Type | Status |\n| --- | --- | --- | --- |\n| [CL-001](work/CL-001/) | Import a bank file | Bug | Queued |\n');
  fs.mkdirSync(path.join(own, 'work', 'CL-001'), { recursive: true });
  fs.writeFileSync(path.join(own, 'work', 'CL-001', 'item.md'), '# CL-001: Import a bank file\n');
  const chosen = path.join(w.home, 'code', 'ledger');
  fs.mkdirSync(path.join(chosen, 'work', 'LG-001'), { recursive: true });
  const res = await write(w, { folder: chosen, confirm: true });
  assert.equal(res.status, 409, res.text);
  assert.equal(res.json.reason, 'backlog-there');
  assert.ok(fs.existsSync(path.join(own, 'BACKLOG.md')) && fs.existsSync(path.join(own, 'work', 'CL-001', 'item.md')), 'the earlier backlog stays whole');
  assert.deepEqual(fs.readdirSync(chosen), ['work']);
  assert.deepEqual(fs.readdirSync(path.join(chosen, 'work')), ['LG-001']);
  assert.deepEqual(readProject(w.project.dir).folders, []);
});

test('PL-215: what Playout kept for a folderless project moves into its new folder, and the next IDs follow it', async (t) => {
  const w = await folderless(t);
  const own = w.project.dir;
  fs.writeFileSync(path.join(own, 'BACKLOG.md'), '# Cash Ledger backlog\n\n## Items\n\n| ID | Title | Type | Status |\n| --- | --- | --- | --- |\n| [CL-001](work/CL-001/) | Import a bank file | Bug | Queued |\n');
  fs.mkdirSync(path.join(own, 'work', 'CL-001'), { recursive: true });
  fs.writeFileSync(path.join(own, 'work', 'CL-001', 'item.md'), '# CL-001: Import a bank file\n');
  const proposed = path.join(w.home, 'Projects', 'cash-ledger');
  const wrote = await write(w, { folder: proposed });
  assert.equal(wrote.status, 200, wrote.text);
  assert.deepEqual(wrote.json.setUp.moved, ['BACKLOG.md', 'work']);
  assert.deepEqual(wrote.json.items.map((i) => i.id), ['CL-002']);
  assert.equal(fs.existsSync(path.join(own, 'BACKLOG.md')) || fs.existsSync(path.join(own, 'work')), false);
  assert.deepEqual(fs.readdirSync(path.join(proposed, 'work')).sort(), ['CL-001', 'CL-002']);
  assert.deepEqual(parseBacklog(fs.readFileSync(path.join(proposed, 'BACKLOG.md'), 'utf8')).rows.map((r) => r.id), ['CL-001', 'CL-002']);
});

test('PL-215: a project with a code folder shows it read only and writes there; a visitor sees its name only and cannot choose one', async (t) => {
  const w = await folderless(t);
  const cookie = await join(w.server);
  const asVisitor = { cookie, remote: VISITOR_ADDRESS };
  const masked = await call(w.server, 'GET', `/api/projects/${w.p}/backlog-folder`, asVisitor);
  assert.equal(masked.status, 200, masked.text);
  assert.equal(masked.json.path, 'cash-ledger', 'a visitor is told the folder\'s name, not where it is');
  const refused = await write(w, { folder: path.join(w.home, 'Projects', 'cash-ledger') }, asVisitor);
  assert.equal(refused.status, 403);
  assert.equal(fs.existsSync(path.join(w.home, 'Projects')), false);
  assert.equal((await post(w.server, `/api/projects/${w.p}/backlog-folder/open`, {}, asVisitor)).status, 403);

  // The world's own project has its folder: shown as it is, and its backlog goes there.
  const other = (await call(w.server, 'GET', '/api/projects')).json.find((x) => x.name !== 'Cash Ledger').id;
  const shown = await call(w.server, 'GET', `/api/projects/${other}/backlog-folder`);
  assert.deepEqual(shown.json, { path: w.dir, linked: true, exists: true, empty: false });
});
