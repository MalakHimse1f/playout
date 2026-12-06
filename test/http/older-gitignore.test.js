// PL-143: a project whose .playout/.gitignore was written before PL-085 has `/reports/*` and `/updates/*`, which leave
// reports/settled/ and updates/taken/ out of Git. Playout offers the updated rules, writes them only on consent, and
// after that Git tracks the answered report that moved. A .gitignore a person edited is never replaced.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { renderOrder } from '../../src/core/render.js';
import { EARLIER_PROJECT_GITIGNORES } from '../../src/core/project-gitignore-history.js';
import { PROJECT_GITIGNORE } from '../../src/core/project-files.js';
import { reportsDir, reportsHttpPackage } from '../../src/server/reports.js';
import { repositoryHttpPackage } from '../../src/server/repository.js';
import { readRecord } from '../../src/server/store.js';
import { call, world } from './helpers.test.js';

const BEFORE_PL_085 = EARLIER_PROJECT_GITIGNORES.find((text) => /^\/reports\/\*$/m.test(text) && !text.includes('settled') && /^\/features\/\*$/m.test(text));
const git = (cwd, ...args) => spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' });
const ignored = (dir, rel) => git(dir, 'check-ignore', '-q', '--no-index', '--', rel).status === 0;
const gitignore = (dir) => path.join(dir, '.playout', '.gitignore');

/** A project in its own Git repository, committed with an older Playout's .gitignore, and a report waiting on a line. */
async function olderProject(t, text) {
  const w = await world(t, { ready: true, deps: { packages: [reportsHttpPackage, repositoryHttpPackage] } });
  const { dir, f } = w;
  const line = R.planOrders(readRecord(dir, f)).find((o) => o.id === 'history').done[0];
  const report = renderOrder(readRecord(dir, f), {}, 'history').split('```')[1].replace('line: the line, copied as written', `line: ${line}`)
    .replace('happened: what you found', 'happened: No screen shows this.').replace('fix: what it should say, if you know', '');
  fs.writeFileSync(gitignore(dir), text);
  fs.mkdirSync(reportsDir(dir), { recursive: true });
  fs.writeFileSync(path.join(reportsDir(dir), 'from-codex.md'), report);
  assert.equal(git(dir, 'init', '-q').status, 0);
  git(dir, 'add', '-A');
  assert.equal(git(dir, 'commit', '-q', '-m', 'throwaway').status, 0);
  assert.ok(git(dir, 'ls-files').stdout.includes('.playout/reports/from-codex.md'), 'the waiting report is committed');
  return w;
}

test('Project from before PL-085: an answered report moves to settled, Playout offers the updated rules, and after accepting Git tracks it', async (t) => {
  assert.ok(BEFORE_PL_085, 'the .gitignore Playout wrote before PL-085');
  const { server, p, base, dir } = await olderProject(t, BEFORE_PL_085);
  const settled = '.playout/reports/settled/from-codex.md';

  // When a report is answered and moves to settled
  const answered = await call(server, 'POST', `${base}/reports/from-codex`, { body: { action: 'reject', why: 'The month view is out of scope.' } });
  assert.equal(answered.status, 200, answered.text);
  assert.ok(fs.existsSync(path.join(dir, settled)), 'moved to settled');
  assert.equal(ignored(dir, settled), true, 'the older rules leave it out of Git');
  assert.match(git(dir, 'status', '--porcelain').stdout, /^ D \.playout\/reports\/from-codex\.md$/m, 'the committed file shows as deleted');

  // Then Playout offers the updated ignore rules, and writes nothing until the person agrees
  const project = await call(server, 'GET', `/api/projects/${p}`);
  assert.deepEqual(project.json.olderGitignore, { movedOut: true }, 'the project page offers it, and says moved files left Git');
  const offer = await call(server, 'GET', `/api/projects/${p}/tracking`);
  const file = offer.json.files.find((x) => x.file === '.playout/.gitignore');
  assert.deepEqual([file.present, file.same, file.older, file.current, file.text], [true, false, true, BEFORE_PL_085, PROJECT_GITIGNORE]);
  assert.equal((await call(server, 'POST', `/api/projects/${p}/tracking`, { body: {} })).status, 400, 'nothing without consent');
  assert.equal(fs.readFileSync(gitignore(dir), 'utf8'), BEFORE_PL_085, 'still the older rules');

  // and after accepting, Git tracks the moved file
  const accepted = await call(server, 'POST', `/api/projects/${p}/tracking`, { body: { consent: true } });
  assert.equal(accepted.status, 200, accepted.text);
  assert.deepEqual(accepted.json.files.map((x) => [x.file, x.same, x.older]), [['.playout/.gitignore', true, false], ['.playout/.gitattributes', true, false]]);
  assert.equal(fs.readFileSync(gitignore(dir), 'utf8'), PROJECT_GITIGNORE);
  assert.equal(ignored(dir, settled), false, 'no longer ignored');
  assert.equal(git(dir, 'add', '-A').status, 0);
  assert.ok(git(dir, 'ls-files').stdout.split('\n').includes(settled), 'Git tracks the moved file');
  assert.equal((await call(server, 'GET', `/api/projects/${p}`)).json.olderGitignore, undefined, 'nothing more to offer');
  assert.equal(git(dir, 'log', '--format=%s').stdout.trim(), 'throwaway', 'Playout committed nothing');
});

test('a .gitignore a person edited is not offered the update and is kept on consent', async (t) => {
  const mine = `${BEFORE_PL_085}# kept out on purpose\n/drafts/\n`;
  const { server, p, base, dir } = await olderProject(t, mine);
  assert.equal((await call(server, 'POST', `${base}/reports/from-codex`, { body: { action: 'reject', why: 'Out of scope.' } })).status, 200);
  assert.equal((await call(server, 'GET', `/api/projects/${p}`)).json.olderGitignore, undefined);
  const offer = await call(server, 'GET', `/api/projects/${p}/tracking`);
  assert.equal(offer.json.files[0].older, false);
  const accepted = await call(server, 'POST', `/api/projects/${p}/tracking`, { body: { consent: true } });
  assert.equal(accepted.status, 200, accepted.text);
  assert.equal(fs.readFileSync(gitignore(dir), 'utf8'), mine, 'the person\'s rules are kept');
});

test('the .gitignore PL-085 wrote is offered the update without saying answered reports leave Git', async (t) => {
  const { server, p } = await olderProject(t, EARLIER_PROJECT_GITIGNORES.at(-1));
  assert.deepEqual((await call(server, 'GET', `/api/projects/${p}`)).json.olderGitignore, { movedOut: false });
});
