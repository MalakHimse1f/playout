// Settings: picking a sizing mode and its number is enough to save, and whatever holds a save up is
// named, with the item to change, so the page can mark it in yellow and take the person there.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import test from 'node:test';

const core = new URL('../../src/core/', import.meta.url).href;
const hook = `export const resolve = (spec, context, next) => next(spec.startsWith('/core/') ? ${JSON.stringify(core)} + spec.slice(6) : spec, context);`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);

globalThis.document ??= { addEventListener() {}, removeEventListener() {}, querySelector: () => null };
globalThis.addEventListener ??= () => {};
const { basisProblem, handBasis, routeName, settleHand, sizeWords, stampOf } = await import('../../src/web/js/settings/rules.js');
const { changes, clone, playbookProblems, problems, revert, write } = await import('../../src/web/js/settings/model.js');
const { allowanceProblem } = await import('../../src/server/settings-log.js');

const src = (path) => readFileSync(new URL(`../../src/web/${path}`, import.meta.url), 'utf8');

// The project as the owner had it: ten engineer days, in the team's own words.
const saved = () => ({
  name: 'Habit tracker', unit: 'days', targets: [{ id: 'iphone', states: ['portrait'] }],
  allowance: { n: 10, by: 'Lane', on: '2026-12-03', route: 'words', basis: 'The biggest piece we take in one go without splitting it.' },
});

/** What the sizing mode control does: the mode, the number it brings, and the basis Playout writes. */
function pickAgentTime(base) {
  const draft = clone(base);
  write(draft, ['unit'], 'agent-time');
  write(draft, ['allowance', 'n'], 60);
  settleHand(base, draft);
  return draft;
}

test('picking agent time and 60 minutes is enough: nothing else is asked before saving', () => {
  const base = saved();
  const draft = pickAgentTime(base);
  assert.equal(basisProblem(base, draft), null, 'the page lets it save');
  assert.deepEqual(problems(base, draft), []);
  assert.equal(allowanceProblem(base, draft), null, 'and the server takes it');
  assert.equal(draft.allowance.route, 'hand');
  assert.equal(draft.allowance.basis, 'Set by hand to 1h of one agent’s time per hand-off.');
  assert.deepEqual(stampOf(base, draft, 'Lane', '2026-12-04'), { by: 'Lane', on: '2026-12-04', default: undefined });
});

test('the same holds for a number typed by hand, in any unit', () => {
  const base = saved();
  const draft = clone(base);
  write(draft, ['allowance', 'n'], 12);
  settleHand(base, draft);
  assert.equal(draft.allowance.basis, 'Set by hand to 12 days per hand-off.');
  assert.equal(allowanceProblem(base, draft), null);
  assert.deepEqual(problems(base, draft), []);
});

test('a reason the person wrote is kept through later changes by hand', () => {
  const base = saved();
  const draft = pickAgentTime(base);
  write(draft, ['allowance', 'basis'], 'Our reviewers read an hour of work in one sitting.');
  write(draft, ['allowance', 'n'], 75);
  settleHand(base, draft, { keepBasis: true });
  assert.equal(draft.allowance.basis, 'Our reviewers read an hour of work in one sitting.');
  assert.equal(draft.allowance.route, 'hand');
});

test('going back to the saved number and mode leaves nothing to save', () => {
  const base = saved();
  const draft = pickAgentTime(base);
  write(draft, ['unit'], 'days');
  write(draft, ['allowance', 'n'], 10);
  settleHand(base, draft);
  assert.deepEqual(changes(base, draft), []);
});

test('undoing the mode in the review list takes the basis Playout wrote with it', () => {
  const base = saved();
  const draft = pickAgentTime(base);
  revert(base, draft, ['unit']);
  assert.equal(draft.allowance.basis, handBasis(draft), 'still a change of the number, said as such');
  revert(base, draft, ['allowance', 'n']);
  assert.deepEqual(changes(base, draft).filter((c) => !c.minor), [], 'both undone: back to what is saved');
  assert.equal(draft.allowance.basis, base.allowance.basis);
});

test('records saved before keep reading as they did, and the new route has words', () => {
  assert.equal(routeName('words'), 'The team’s own words');
  assert.equal(routeName('preset'), 'A preset');
  assert.equal(routeName('history'), 'The team’s history');
  assert.equal(routeName('hand'), 'Set by hand');
  assert.equal(routeName('something-older'), null);
  const base = saved();
  const draft = pickAgentTime(base);
  const route = changes(base, draft).find((c) => c.key === 'allowance.route');
  assert.equal(route.before, 'The team’s own words');
  assert.equal(route.after, 'Set by hand');
  // an older file with no route and the default still reads and saves
  const old = { unit: 'days', allowance: { n: 10, basis: 'The default.', default: true } };
  assert.equal(basisProblem(old, clone(old)), null);
});

test('the allowance reads in plain words, never by its stored unit id', () => {
  assert.equal(sizeWords({ unit: 'agent-time', allowance: { n: 90 } }), '1h 30m of one agent’s time');
  assert.equal(sizeWords({ unit: 'points', allowance: { n: 8 } }), '8 points');
  assert.equal(sizeWords({ allowance: { n: 3 } }), '3 days');
  assert.doesNotMatch(src('js/settings/history.js'), /`\$\{value\.n\} \$\{value\.unit\}`/);
});

test('each thing that holds a save up names the item to change, and that item is marked on the page', () => {
  const base = saved();
  const draft = clone(base);
  draft.name = ' ';
  draft.targets = [{ id: 'iphone', states: [] }];
  draft.allowance = { ...draft.allowance, n: 0, basis: '' };
  draft.checks = { build: 'npm run build | tee out', allow: ['a && b'] };
  draft.folders = [{ label: 'web', path: 'C:\\code\\web' }, { label: 'Web', path: '' }];
  const found = problems(base, draft);
  assert.deepEqual(found.map((p) => p.field), ['name', 'folder:1:label', 'folder:1:path', 'target:iphone', 'allowance-n', 'allowance-basis', 'check:build', 'allow:a && b']);
  assert.ok(found.every((p) => p.sec && p.text));
  assert.doesNotMatch(found.find((p) => p.field === 'target:iphone').text, /^iphone/, 'a target by its name, not its id');
  // every kind of key has its control marked with data-block in the section that shows it
  const marks = {
    name: ['js/settings/about.js', "block: 'name'"],
    folders: ['js/settings/about.js', "dataset.block = 'folders'"],
    'folder:': ['js/folders.js', 'block: `folder:${i}:label`'],
    targets: ['js/settings/platforms.js', "block: 'targets'"],
    'target:': ['js/settings/platforms.js', 'block: `target:${t.id}`'],
    'allowance-n': ['js/settings/allowance.js', "block: 'allowance-n'"],
    'allowance-basis': ['js/settings/allowance.js', "block: 'allowance-basis'"],
    unit: ['js/settings/allowance.js', "block: 'unit'"],
    'check:': ['js/settings/checks.js', 'block: `check:${c.id}`'],
    'allow:': ['js/settings/checks.js', 'block: `allow:${cmd}`'],
  };
  for (const [key, [file, needle]] of Object.entries(marks)) assert.ok(src(file).includes(needle), `${key} is marked in ${file}`);
});

test('a blocked save lists every blocker with a way to it, and pressing Save goes to the first', () => {
  const page = src('js/settings/page.js');
  assert.match(page, /problems\.map\(\(p, i\) => h\('li'/, 'every blocker is listed, not only the first');
  assert.match(page, /'Show me'/);
  assert.doesNotMatch(page, /disabled: d\.saving \|\| problems\.length/, 'Save is held, not dead');
  assert.match(page, /onclick: \(\) => \(problems\.length \? goToProblem\(problems\[0\]\) : saveSettings\(\)\)/);
  assert.match(page, /markBlocking\(body, blockers\(\)/, 'marks follow the blockers on every change, so a fixed item clears');
});

test('the warning is the Backlog’s yellow, as a full border and fill, never a left edge', () => {
  const css = src('css/settings.css');
  const rule = css.match(/\.sx-block \{[^}]*\}/)[0];
  assert.match(rule, /var\(--bl-warn-fill\)/);
  assert.match(rule, /var\(--bl-warn-bd\)/);
  assert.doesNotMatch(rule, /border-left|inset/);
  assert.match(css, /\.sx-blocks \{[^}]*border: 1px solid var\(--bl-warn-bd\)[^}]*background: var\(--bl-warn-fill\)/);
  assert.match(css, /\.su-blocked \{[^}]*var\(--bl-warn-bd\)/, 'a change an agent proposed that cannot apply says so in yellow');
});

test('other settings screens that wait on input mark what is missing instead of sitting dead', () => {
  const held = [
    ['js/settings/kit-review.js', /held\(h\('button\.btn\.pri', \{ type: 'button', data: \{ k: 'kc-send' \}/],
    ['js/settings/setup.js', /held\(h\(`button\.btn\.pri\$\{sending \? '\.busy' : ''\}`, \{ type: 'button', data: \{ k: `\$\{kind\}-send` \}/],
    ['js/settings/profile.js', /data: \{ k: 'pi-submit' \}/],
    ['js/settings/playbook.js', /held\(h\('button\.btn\.sm', \{ type: 'button', data: \{ k: 'pb-try-past' \}/],
  ];
  for (const [file, re] of held) assert.match(src(file), re, file);
  assert.match(src('js/settings/profile.js'), /ctx\.point\('about', 'folders'/, 'the scan waits on a folder: it goes to the code folders');
  assert.match(src('js/settings/history.js'), /Back to the earlier \$\{amount\(limit\.before\)\}/, 'restoring says what it returns to');
  assert.doesNotMatch(src('js/settings/allowance.js'), /What unit do you size in\?/, 'the mode chosen above is not asked again');
});

test('a Playbook setting that blocks saving marks the Playbook entry, and the mark clears once fixed', () => {
  const base = { ...saved(), playbook: { backers: ['product', 'engineering', 'design'] } };
  const draft = clone(base);
  write(draft, ['playbook', 'backers'], ['product']);
  const found = problems(base, draft);
  assert.ok(found.length, 'the server would refuse it, so the page holds the save');
  assert.ok(found.every((p) => p.sec === 'playbook' && p.field === 'playbook.backers' && p.text), 'the Playbook section, at the backers it shows');
  assert.equal(new Set(found.map((p) => p.text)).size, found.length, 'each message said once');
  write(draft, ['playbook', 'backers'], ['product', 'engineering']);
  assert.deepEqual(problems(base, draft), [], 'the last blocking input corrected: nothing holds the save');
  // the Settings menu marks a section from the same list, and the Playbook marks its own parts from it too
  assert.match(src('js/settings/page.js'), /const blocked = new Set\(blockers\(\)\.map\(\(p\) => p\.sec\)\)/);
  assert.match(src('js/settings/playbook.js'), /playbookProblems\(pb\(\)\)/);
  assert.ok(src('js/settings/playbook.js').includes("el.dataset.block = `playbook.${key}`"));
});

test('every blocking Playbook problem marks a part the Playbook section shows, so Show me lands on it', () => {
  const pb = src('js/settings/playbook.js');
  const map = pb.match(/Object\.entries\(\{([^}]*)\}\)\s*\.forEach\(\(\[key, el\]\) => \{ el\.dataset\.block = `playbook\.\$\{key\}`/);
  assert.ok(map, 'the Playbook names the parts it marks in one place');
  const shown = new Set([...map[1].matchAll(/(\w+)(?:\s*:\s*\w+)?/g)].map((m) => `playbook.${m[1]}`));
  const blocking = {
    backingRules: [{ id: 'rule-screen-1', when: 'screen', roles: ['product'] }],
    checklistDefs: { 'perf-budget': { label: '', evidence: ['decision'] } },
    outputs: { format: 'tracker-json', fields: { title: 'title', body: 'secretField' } },
  };
  const found = playbookProblems(blocking);
  assert.deepEqual(found.map((p) => p.field), ['playbook.checklists', 'playbook.backingRules', 'playbook.outputs'],
    'custom checklist items are fixed with the decision checklists; rules and outputs at their own inputs');
  for (const p of found) assert.ok(shown.has(p.field), `${p.field} is marked in the Playbook section`);
});

test('backing rules that are not a list still show where Show me lands, and the page does not throw', () => {
  assert.deepEqual(playbookProblems({ backingRules: {} }).map((p) => p.field), ['playbook.backingRules']);
  assert.deepEqual(playbookProblems({ backingRules: [{ when: 'screen', roles: 'product' }] }).map((p) => p.field), ['playbook.backingRules']);
  const pb = src('js/settings/playbook.js');
  assert.match(pb, /const rules = Array\.isArray\(p\.backingRules\) \? p\.backingRules : \[\];/, 'an object or text is read as no rules');
  assert.match(pb, /rulesBox\.hidden = !rules\.length && !rulesWrong;/, 'the list stays visible while it has a problem');
  assert.match(pb, /'Not a list of rules in playout\.json\.'/, 'and says what is wrong, with a way to remove it');
  assert.match(pb, /Array\.isArray\(r\?\.roles\) \? r\.roles\.join\(', '\) : 'none'/, 'roles that are not a list do not throw');
});

test('Add rule is held until the new backing rule passes the playbook checks', () => {
  assert.ok(playbookProblems({ backingRules: [{ when: 'screen', roles: ['product'] }] }).length, 'one role is not a valid rule');
  assert.deepEqual(playbookProblems({ backingRules: [{ when: 'screen', roles: ['product', 'engineering'] }] }), []);
  const pb = src('js/settings/playbook.js');
  const twenty = Array.from({ length: 20 }, (_, i) => ({ id: `rule-${i}`, when: 'screen', roles: ['product', 'engineering'] }));
  assert.ok(playbookProblems({ backingRules: [...twenty, twenty[0]] }).length, 'a 21st rule is too many');
  assert.match(pb, /const ruleValid = \(\) => !playbookProblems\(\{ backingRules: \[\.\.\.rules, newRule\(\)\] \}\)\.length;/, 'the same checks on the list it would save, not a copy of them');
  assert.match(pb, /held\(h\('button\.btn\.sm', \{ type: 'button', data: \{ k: 'pb-rule-add' \}, onclick: addRule \}, 'Add rule'\), \{ ready: ruleValid,/);
});

test('a check and the Playbook both block: fixing one leaves the other, fixing both frees the save', () => {
  const base = { ...saved(), playbook: { backers: ['product', 'engineering'] } };
  const draft = clone(base);
  write(draft, ['playbook', 'backers'], ['product']);
  write(draft, ['checks', 'build'], 'npm run build | tee out');
  assert.deepEqual([...new Set(problems(base, draft).map((p) => p.sec))], ['checks', 'playbook']);
  write(draft, ['playbook', 'backers'], ['product', 'engineering']);
  assert.deepEqual(problems(base, draft).map((p) => p.field), ['check:build'], 'the Playbook fixed: only the check is left');
  write(draft, ['checks', 'build'], 'npm run build');
  assert.deepEqual(problems(base, draft), []);
});

test('on phones the folded section picker marks every blocked section, closed and open', () => {
  const page = src('js/settings/page.js');
  assert.match(page, /blocked\.has\(id\) \? \(horizontal \? h\('i\.mk', \{ data: \{ s: 'needs you' \}/, 'the phone row marks it the way the picker reads');
  assert.match(page, /h\('div\.seg\.st-tabs', \{ data: \{ flag: 'needs you'/, 'and asks the closed picker to show it too');
  assert.match(src('css/settings.css'), /:is\(\.st-tabs, \.pk-list\[aria-label="Settings section"\]\) \.mk\[data-s="needs you"\] \{[^}]*var\(--bl-warn-mark\)/, 'in the desktop dot’s yellow');
});
