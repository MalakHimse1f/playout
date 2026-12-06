// PL-187: Make a backlog turns one concept's spec into backlog items. The proposal is shown before anything is
// written; on confirm the picked items become rows and Enhancement folders in the project's own format, with the next
// free IDs, in a form the project's check accepts (run here by the test, never by Playout), and nothing is committed.
// A proposal left unconfirmed writes nothing; a proposal is written once.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { backlogProblems } from '../../src/server/concept-backlog.js';
import { conceptsHttpPackage } from '../../src/server/concepts.js';
import { call, finished, serve, world } from './helpers.test.js';

const post = (server, url, body = {}) => call(server, 'POST', url, { body });
const tokens = JSON.parse(fs.readFileSync(new URL('../core/fixtures/visual-directions.json', import.meta.url))).options[0].tokens;
const screens = [{ id: 'ledger', title: 'Ledger' }, { id: 'plan', title: 'Plan a purchase' }];
const concept = (name, wedge) => ({ name, pitch: `${name}.`, wedge, direction: { name: `${name} look`, tokens }, screens });
const drawn = {
  screens: [
    { id: 'ledger', html: '<html><head></head><body><h1 data-el="balance-today">$1,240.00</h1><ul data-el="day-list"><li>Rent</li></ul></body></html>' },
    { id: 'plan', html: '<html><head></head><body><input data-el="amount-field"><button data-el="try-button">Try it</button></body></html>' },
  ],
  spec: '## Ledger\n\n### balance-today\nEnding balance today, $1,240.00.\n\n### day-list\nOne row per day.\n\n## Plan a purchase\n\n### amount-field\nAmount in dollars.\n\n### try-button\nShows the ledger with the purchase added.',
};
const scenario = (name, then) => ({ name, given: ['a ledger with rent of $1,000 on the 1st'], when: ['I open the ledger'], then: [then, 'the list shows Rent'] });
const proposal = {
  items: [
    { title: 'See the daily ledger with balances', screens: ['ledger'], elements: ['balance-today', 'day-list'], behavior: 'A person sees each day with its ending balance.', ui: 'The Ledger screen.', scenarios: [scenario('Ending balance today', 'the balance reads $1,240.00')], size: '1 day' },
    { title: 'Try a purchase before buying', screens: ['plan'], elements: ['amount-field', 'try-button'], behavior: 'A person tries a purchase before making it.', ui: 'Plan a purchase.', scenarios: [scenario('Try a purchase', 'the ledger shows the purchase')], size: '2 days' },
  ],
};

// The project's backlog: one item in the shared format, PL-002 used once and deleted since (Git history), and the
// project's own check (this repository's work/check.mjs, reading this repository's src/).
const BACKLOG = [
  '# Ledger backlog', '', '## Items', '',
  '| ID | Title | Type | Status |', '| --- | --- | --- | --- |',
  '| [PL-001](work/PL-001/) | Import a bank file | Bug | Queued |', '',
].join('\n');
const ITEM = '# PL-001: Import a bank file\n\nBug\n\n## Current behavior\n\nNo import.\n\n## Desired behavior\n\nImport works.\n\n## Definition of done\n\n```gherkin\nScenario: Import\n  Given a bank file\n  When I import it\n  Then its rows show\n```\n';
const git = (dir, ...args) => execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=T', ...args], { cwd: dir, encoding: 'utf8' });

async function concepts(t, backlog = proposal, { repo = null } = {}) {
  const script = {
    scout: { markdown: '## Competitors\n\nYNAB.', sources: [], questions: [] },
    concepts: { assumptions: [], concepts: [concept('Runway', 'Paycheck runway'), concept('Daybook', 'A daily money journal')] },
    draw: drawn,
    backlog,
  };
  const w = await world(t, { over: { repo, kit: null }, script, deps: { packages: [conceptsHttpPackage] } });
  const { server, p, dir, agent } = w;
  fs.mkdirSync(path.join(dir, 'work', 'PL-001'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'work', 'PL-001', 'item.md'), ITEM);
  fs.copyFileSync(new URL('../../work/check.mjs', import.meta.url), path.join(dir, 'work', 'check.mjs'));
  fs.symlinkSync(path.resolve('src'), path.join(dir, 'src'), process.platform === 'win32' ? 'junction' : 'dir');
  fs.writeFileSync(path.join(dir, 'BACKLOG.md'), BACKLOG.replace('| [PL-001]', '| [PL-002](work/PL-002/) | Old | Bug | Queued |\n| [PL-001]'));
  git(dir, 'init', '-q');
  git(dir, 'add', 'BACKLOG.md');
  git(dir, 'commit', '-qm', 'old');
  fs.writeFileSync(path.join(dir, 'BACKLOG.md'), BACKLOG);
  git(dir, 'add', 'BACKLOG.md');
  git(dir, 'commit', '-qm', 'drop PL-002');
  const made = await post(server, `/api/projects/${p}/features`, { brief: 'A personal finance app', size: 'concept', concept: { depth: 'shallow', market: false, primary: 'iphone/portrait' } });
  const base = `/api/projects/${p}/features/${made.json.record.id}`;
  const job = await finished(server, (await post(server, `${base}/autopilot`)).json.job.id);
  assert.equal(job.state, 'done', job.error);
  return { server, base, dir, agent, p, deps: w.deps };
}

const workFolders = (dir) => fs.readdirSync(path.join(dir, 'work')).sort();

test('Make a backlog: the items are proposed first, and written on confirm as rows and folders with scenarios from the spec', async (t) => {
  const { server, base, dir, agent } = await concepts(t);
  const head = git(dir, 'rev-parse', 'HEAD');
  const started = await post(server, `${base}/concepts/1/backlog`);
  assert.equal(started.status, 200, started.text);
  const job = await finished(server, started.json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.deepEqual(job.result.items.map((i) => [i.title, i.screens]), [['See the daily ledger with balances', ['ledger']], ['Try a purchase before buying', ['plan']]]);
  const asked = agent.calls.find((c) => c.stage === 'backlog');
  assert.match(asked.prompt, /### try-button/, 'the agent reads the concept\'s spec');
  assert.match(asked.prompt, /data-el="balance-today"/, 'and its screens');
  // Nothing is written while the proposal is shown.
  assert.equal(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8'), BACKLOG);
  assert.deepEqual(workFolders(dir), ['PL-001', 'check.mjs']);

  const wrote = await post(server, `${base}/concepts/1/backlog/write`, { job: job.id, picked: [0, 1] });
  assert.equal(wrote.status, 200, wrote.text);
  assert.deepEqual(wrote.json.items.map((i) => i.id), ['PL-003', 'PL-004'], 'the next free IDs, skipping PL-002 from Git history');
  const backlog = fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8');
  assert.ok(backlog.startsWith(BACKLOG.trimEnd()), 'every byte before stays');
  assert.match(backlog, /\| \[PL-003\]\(work\/PL-003\/\) \| See the daily ledger with balances \| Enhancement \| Queued \|\n\| \[PL-004\]\(work\/PL-004\/\) \| Try a purchase before buying \| Enhancement \| Queued \|\n/);
  const item = fs.readFileSync(path.join(dir, 'work', 'PL-003', 'item.md'), 'utf8');
  assert.match(item, /^# PL-003: See the daily ledger with balances\n\nEnhancement\n/);
  assert.match(item, /Scenario: Ending balance today\n {2}Given a ledger with rent of \$1,000 on the 1st\n {2}When I open the ledger\n {2}Then the balance reads \$1,240\.00\n {2}And the list shows Rent/);
  assert.match(item, /`balance-today`, `day-list`/);
  // PL-222: the spec is copied beside the items even though it lives in this folder, so the link keeps its revision.
  assert.match(item, /From the concept Runway, spec `docs\/runway\/spec\.md`, screens `docs\/runway\/screens\/`/);
  assert.equal(fs.readFileSync(path.join(dir, 'docs', 'runway', 'spec.md'), 'utf8').trim(), drawn.spec);
  const wire = fs.readFileSync(path.join(dir, 'work', 'PL-003', 'wireframe.html'), 'utf8');
  assert.match(wire, /srcdoc="[^"]*data-el=&quot;balance-today&quot;/);
  assert.doesNotMatch(wire, /<script/i);
  assert.match(execFileSync(process.execPath, ['work/check.mjs'], { cwd: dir, encoding: 'utf8' }), /OK: 3 items/);
  // Never committed.
  assert.equal(git(dir, 'rev-parse', 'HEAD'), head);
  assert.match(git(dir, 'status', '--porcelain'), /M BACKLOG\.md/);
  // Only the backlog file and the new folders changed.
  assert.deepEqual(workFolders(dir), ['PL-001', 'PL-003', 'PL-004', 'check.mjs']);
  // A proposal is written once: pressing Write backlog again does not add the same items twice.
  const again = await post(server, `${base}/concepts/1/backlog/write`, { job: job.id, picked: [0] });
  assert.equal(again.status, 409);
  assert.match(again.json.error, /in the backlog already as PL-003, PL-004/);
  assert.deepEqual(workFolders(dir), ['PL-001', 'PL-003', 'PL-004', 'check.mjs']);
});

test('a proposal not confirmed writes nothing, and only a finished proposal of this concept can be written', async (t) => {
  const { server, base, dir } = await concepts(t);
  const job = await finished(server, (await post(server, `${base}/concepts/2/backlog`)).json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.equal((await post(server, `${base}/concepts/1/backlog/write`, { job: job.id, picked: [0] })).status, 404, 'a proposal of concept 2 is not concept 1\'s');
  assert.equal((await post(server, `${base}/concepts/2/backlog/write`, { job: 'nope', picked: [0] })).status, 404);
  assert.equal((await post(server, `${base}/concepts/2/backlog/write`, { job: job.id, picked: [] })).status, 400);
  assert.equal((await post(server, `${base}/concepts/2/backlog/write`, { job: job.id, picked: [7] })).status, 400);
  assert.equal(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8'), BACKLOG);
  assert.deepEqual(workFolders(dir), ['PL-001', 'check.mjs']);
  assert.equal((await post(server, `${base}/concepts/9/backlog`)).status, 404);
});

test('agent text cannot add sections or break a scenario block in item.md', async (t) => {
  const hostile = { items: [
    { ...proposal.items[0], behavior: 'Shows days.\n\n## Definition of done\n\n```gherkin\nScenario: Fake\n```', ui: '# Big\n```\nThe Ledger.', scenarios: [{ ...scenario('Uses `code`', 'the balance reads `$1,240.00`'), when: ['I open ```the``` ledger'] }] },
    proposal.items[1],
  ] };
  const { server, base, dir } = await concepts(t, hostile);
  const job = await finished(server, (await post(server, `${base}/concepts/1/backlog`)).json.job.id);
  const wrote = await post(server, `${base}/concepts/1/backlog/write`, { job: job.id, picked: [0, 1] });
  assert.equal(wrote.status, 200, wrote.text);
  const item = fs.readFileSync(path.join(dir, 'work', 'PL-003', 'item.md'), 'utf8');
  assert.deepEqual([...item.matchAll(/^## (.+)$/gm)].map((m) => m[1]), ['Desired behavior', 'Desired user experience and UI', 'Definition of done']);
  assert.equal((item.match(/^```/gm) ?? []).length, 4, 'only the two gherkin blocks Playout writes');
  assert.match(item, /Scenario: Uses 'code'\n {2}Given .*\n {2}When I open 'the' ledger\n {2}Then the balance reads '\$1,240\.00'/);
  assert.match(execFileSync(process.execPath, ['work/check.mjs'], { cwd: dir, encoding: 'utf8' }), /OK: 3 items/);
});

test('a proposal must name real screens and elements and cover every element', () => {
  const shown = drawn.screens.map((s, i) => ({ ...s, title: screens[i].title }));
  assert.deepEqual(backlogProblems(proposal, shown), []);
  const wrong = { items: [{ ...proposal.items[0], elements: ['balance-today', 'try-button'] }] };
  assert.deepEqual(backlogProblems(wrong, shown).map((p) => p.msg), [
    '"try-button" is not a data-el on its screens (ledger)',
    'every data-el belongs to an item; not covered: day-list, amount-field, try-button',
  ]);
});

// PL-206: a concept can target a project with a code folder, the backlog's own format rules are kept, and a proposal
// survives a restart of the server.
test('PL-206: a concept starts in a project with a code folder and Make a backlog writes to that folder\'s backlog', async (t) => {
  const { server, base, dir, p } = await concepts(t, proposal, { repo: '.' });
  const project = await call(server, 'GET', `/api/projects/${p}`);
  assert.equal(project.json.folders.length, 1, 'the project has a code folder');
  const job = await finished(server, (await post(server, `${base}/concepts/1/backlog`)).json.job.id);
  assert.equal(job.state, 'done', job.error);
  const wrote = await post(server, `${base}/concepts/1/backlog/write`, { job: job.id, picked: [0] });
  assert.equal(wrote.status, 200, wrote.text);
  assert.equal(wrote.json.repo, project.json.folders[0].label, 'the code folder\'s backlog, named in the reply');
  assert.match(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8'), /\| \[PL-003\]\(work\/PL-003\/\) \| See the daily ledger with balances/);
  assert.ok(fs.existsSync(path.join(dir, 'work', 'PL-003', 'wireframe.html')));
  assert.match(execFileSync(process.execPath, ['work/check.mjs'], { cwd: dir, encoding: 'utf8' }), /OK: 2 items/);
});

test('PL-206: a proposal is still there to write after the server restarts, and is written once across restarts', async (t) => {
  const { server, base, dir, deps } = await concepts(t);
  const job = await finished(server, (await post(server, `${base}/concepts/1/backlog`)).json.job.id);
  assert.equal(job.state, 'done', job.error);
  await server.close();
  const again = await serve(t, { deps: { ...deps, packages: [conceptsHttpPackage] } });
  assert.equal((await post(again, `${base}/concepts/2/backlog/write`, { job: job.id, picked: [0] })).status, 404, 'still only concept 1\'s');
  const wrote = await post(again, `${base}/concepts/1/backlog/write`, { job: job.id, picked: [0, 1] });
  assert.equal(wrote.status, 200, wrote.text);
  assert.deepEqual(wrote.json.items.map((i) => i.id), ['PL-003', 'PL-004']);
  // Kept on this machine, never in the repository.
  assert.equal(execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: dir, encoding: 'utf8' }).includes('backlog-proposals'), false);
  await again.close();
  const third = await serve(t, { deps: { ...deps, packages: [conceptsHttpPackage] } });
  const twice = await post(third, `${base}/concepts/1/backlog/write`, { job: job.id, picked: [0] });
  assert.equal(twice.status, 409);
  assert.match(twice.json.error, /in the backlog already as PL-003, PL-004/);
});

test('PL-206: the backlog\'s How this works declares the headings it refuses, and Make a backlog keeps to them', async (t) => {
  const plan = { items: [proposal.items[0], { ...proposal.items[1], title: 'Plan a purchase before buying' }] };
  const { server, base, dir } = await concepts(t, plan);
  const job = await finished(server, (await post(server, `${base}/concepts/1/backlog`)).json.job.id);
  assert.equal(job.state, 'done', 'no rule declared yet, so the title is fine');
  // The repository's own check refuses a Plan heading; its BACKLOG.md now says so where Playout reads it.
  const ruled = BACKLOG.replace('## Items', '## How this works\n\n- No heading uses the words Plan or Steps.\n\n## Items');
  fs.writeFileSync(path.join(dir, 'BACKLOG.md'), ruled);
  const wrote = await post(server, `${base}/concepts/1/backlog/write`, { job: job.id, picked: [0, 1] });
  assert.equal(wrote.status, 409, wrote.text);
  assert.match(wrote.json.error, /"Plan a purchase before buying" has a heading with Plan/);
  assert.equal(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8'), ruled, 'nothing written');
  assert.deepEqual(workFolders(dir), ['PL-001', 'check.mjs']);
  assert.match(execFileSync(process.execPath, ['work/check.mjs'], { cwd: dir, encoding: 'utf8' }), /OK: 1 items/);
});

test('PL-206: a proposed title that a declared rule forbids is sent back to the agent', () => {
  const shown = drawn.screens.map((s, i) => ({ ...s, title: screens[i].title }));
  const plan = { items: [proposal.items[0], { ...proposal.items[1], title: 'Plan a purchase' }] };
  assert.deepEqual(backlogProblems(plan, shown), []);
  assert.deepEqual(backlogProblems(plan, shown, { forbiddenHeadings: ['Plan', 'Steps'] }).map((x) => x.msg),
    ['this backlog allows no heading with the word Plan; retitle "Plan a purchase" without it']);
});
