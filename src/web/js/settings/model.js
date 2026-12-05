// What playout.json holds, said in words: the fields a person can change, how a change reads before and after,
// how it is undone, how pending changes move onto a file that changed meanwhile, and how the file is written.
// Pure: no DOM, no server.

import { folderProblems, storedFolders } from '/core/folders.js';
import { formatMinutes, isAgentTime } from '/core/sizing.js';
import { validatePlaybook } from '/core/playbook-policy.js';
import { flagName, providerName, targetName, templateName } from '../steps/common.js';
import { basisProblem, handBasis, routeName, settleHand, stampOf } from './rules.js';
import { plural } from '../ui.js';

export const STEPS = [
  { id: 'brief', name: 'Brief', what: 'The idea, in your own words.', locked: 'Every feature starts from a brief.' },
  { id: 'research', name: 'Research', what: 'Reads the project before asking anything.', locked: 'What is known and what is assumed has to be stated.' },
  { id: 'decide', name: 'Decide', what: 'Facts, then priced options, chosen by a person.', locked: 'Every decision has to be made by a named person or a named convention.' },
  { id: 'scope', name: 'Scope', what: 'Cuts the choices to fit the allowance.' },
  { id: 'layout', name: 'Layout', what: 'Every screen on every target and state.' },
  { id: 'spec', name: 'Spec', what: 'The slice written in your template, and the hand-off.', locked: 'The hand-off states size, scope and the ready check here.' },
  { id: 'backlog', name: 'Backlog', what: 'Work orders for people and coding agents.' },
];

export const FACT_KINDS = [
  { id: 'audience', name: 'Audience', what: 'Who it is for' },
  { id: 'outcome', name: 'Outcome', what: 'What should change, and how it is measured' },
  { id: 'data', name: 'Data', what: 'What data it can read and write' },
  { id: 'platforms', name: 'Platforms', what: 'Where it ships', locked: 'Always asked: the targets of a feature come from it.' },
  { id: 'constraint', name: 'Constraints', what: 'What is fixed: a date, a rule, a law' },
  { id: 'dependency', name: 'Dependencies', what: 'What it waits on: a team, an API' },
];

export const REQUIRED_STATES = [
  { id: 'empty', name: 'Empty', what: 'Nothing to show yet' },
  { id: 'loading', name: 'Loading', what: 'Waiting for data' },
  { id: 'error', name: 'Error', what: 'Something failed' },
  { id: 'offline', name: 'Offline', what: 'No connection' },
];

export const SIGNOFF = [
  { id: 'new-infrastructure', what: 'A new service, job runner, extension target or SDK' },
  { id: 'data-model', what: 'What is stored changes shape' },
  { id: 'privacy', what: 'A permission, or personal data' },
  { id: 'billing', what: 'Money, plans or purchases' },
  { id: 'navigation', what: 'How people move through the app' },
  { id: 'release', what: 'Store review, flags or rollout' },
].map((f) => ({ ...f, name: flagName(f.id) }));

export const BUILTIN_TEMPLATES = {
  gwt: { name: templateName('gwt'), sample: 'Given a habit due today\nWhen the person checks it off\nThen its row shows a filled mark' },
  ears: { name: templateName('ears'), sample: 'While a habit is due today,\nwhen the person checks it off,\nthe app shall show a filled mark on its row.' },
  story: { name: templateName('story'), sample: 'As a person with a habit due today,\nI want to check it off,\nso that its row shows a filled mark.' },
  checklist: { name: templateName('checklist'), sample: '[ ] Habit due today, checked off:\n    its row shows a filled mark' },
};

/** The built-in template an unknown id most likely meant, or null. */
export const nearTemplate = (id) => [['story', /stor/i], ['ears', /ears/i], ['checklist', /check/i], ['gwt', /gwt|gherkin|given/i]].find(([, re]) => re.test(id))?.[0] ?? null;

export const BUILD_MODES = [
  { id: 'per-order', name: 'One call per work order', what: 'Orders that share no file run side by side, as many as the build dialog allows at once. The default.' },
  { id: 'waves', name: 'One call per wave', what: 'Each wave of independent orders goes to one agent, or one per builder the lead picks.' },
  { id: 'single', name: 'One call for everything', what: 'One agent builds the whole slice, or one per builder the lead picks. Fewest calls, longest each.' },
];

/** The stages an agent runs, in the order a feature meets them. */
export const ROUTED = [
  { id: 'default', name: 'Every stage', what: 'What a stage runs on unless it says otherwise.', group: 'default' },
  { id: 'ground', name: 'Ground', what: 'Reads the stack, parts and conventions', group: 'feature' },
  { id: 'research', name: 'Research', what: 'Findings that can change a decision', group: 'feature' },
  { id: 'facts', name: 'Facts', what: 'Three to six facts to confirm', group: 'feature' },
  { id: 'decisions', name: 'Decisions', what: 'Priced options with wireframes', group: 'feature' },
  { id: 'layout', name: 'Layout', what: 'Every screen, target and state', group: 'feature' },
  { id: 'visual', name: 'Visual design', what: 'Visual directions, and the concepts autopilot draws', group: 'feature' },
  { id: 'plan', name: 'Plan', what: 'Work orders', group: 'feature' },
  { id: 'build', name: 'Build', what: 'Writes code in your repository', group: 'build' },
  { id: 'review', name: 'Review', what: 'An agent holds what was built against every scenario', group: 'build', optional: true },
  { id: 'fix', name: 'Fix rounds', what: 'Build calls for what the review found missed', group: 'build', hidden: true },
  { id: 'ask', name: 'Ask', what: 'Answers from the ask box', group: 'anytime' },
  { id: 'draft', name: 'Draft', what: 'Versions drafted from a comment', group: 'anytime' },
  { id: 'setup', name: 'Help with a setting', what: 'When you have not picked your own agent for help', group: 'anytime' },
  { id: 'component-kit', name: 'Component kit', what: 'Drafts a kit and answers comments on it, when you have not picked your own agent for help', group: 'anytime' },
];

export const GUARANTEES = [
  'Every decision is accounted for.',
  'Every decision keeps its alternatives, its reason and who made it.',
  'Every scenario states something a user or a test can observe.',
  'Every hand-off states its size, what is out of scope and the ready check.',
  'Nobody changes an agreed decision alone.',
  'What is known and what is assumed is stated.',
  'Everything leaves in an open format.',
  'Nothing drawn can be mistaken for the product.',
];

/** What a build agent accepts as a command: plain words (the server's rule). */
export const PLAIN_COMMAND = /^[\w./-]+(?: [\w./-]+)*$/;

// ---------- reading and writing one field ----------

export const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const stable = (v) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
export const equal = (a, b) => stable(a) === stable(b);

const targetList = (s) => (s.targets ?? []).map((t) => (typeof t === 'string' ? { id: t, states: [] } : t));

export function read(settings, path) {
  if (path[0] === 'order') return targetList(settings).map((t) => t.id);
  if (path[0] === 'targets') return targetList(settings).find((t) => t.id === path[1]);
  return path.reduce((at, key) => at?.[key], settings);
}

/** Sets (or, with undefined, removes) one field. Empty parents that did not exist before are not left behind. */
export function write(settings, path, value) {
  if (path[0] === 'order') {
    const rank = (t) => { const i = (value ?? []).indexOf(t.id); return i < 0 ? Infinity : i; };
    settings.targets = targetList(settings).map(clone).sort((a, b) => rank(a) - rank(b) || 0);
    return;
  }
  if (path[0] === 'targets') {
    const list = targetList(settings);
    const at = list.findIndex((t) => t.id === path[1]);
    if (value === undefined) { if (at >= 0) list.splice(at, 1); }
    else if (at >= 0) list[at] = clone(value);
    else list.push(clone(value));
    settings.targets = list;
    return;
  }
  const parents = [settings];
  for (const key of path.slice(0, -1)) {
    const at = parents.at(-1);
    if (!at[key] || typeof at[key] !== 'object') {
      if (value === undefined) return;
      at[key] = {};
    }
    parents.push(at[key]);
  }
  const leaf = path.at(-1);
  if (value === undefined) {
    delete parents.at(-1)[leaf];
    // "routing.layout": {} says nothing: drop it.
    if (path[0] === 'routing' && path.length === 3 && !Object.keys(parents.at(-1)).length) delete parents[1][path[1]];
    // A folder with no check command left, and then "checks.folders" with no folder, say nothing either.
    if (path[0] === 'checks' && path[1] === 'folders' && path.length === 4) {
      if (!Object.keys(parents[3]).length) delete parents[2][path[2]];
      if (!Object.keys(parents[2]).length) delete parents[1].folders;
    }
  } else parents.at(-1)[leaf] = clone(value);
}

/**
 * "checks.folders" after the code folders were edited: a folder that kept its path but got a new label keeps its
 * check commands under the new label. The same object when nothing moved.
 */
export function followRenames(before, after, byFolder) {
  if (!byFolder) return byFolder;
  let out = byFolder;
  for (const f of after) {
    const was = f.path && before.find((b) => b.path === f.path);
    if (!was || was.label === f.label || !byFolder[was.label] || f.label in byFolder) continue;
    if (out === byFolder) out = { ...byFolder };
    out[f.label] = byFolder[was.label];
    delete out[was.label];
  }
  return out;
}

// ---------- the fields, with how they read ----------

const list = (items) => (items?.length ? items.join(', ') : 'None');
const text = (v) => (v === undefined || v === null || v === '' ? 'Not set' : String(v));
const byId = (rows, id) => rows.find((r) => r.id === id)?.name ?? id;

export const routeText = (r, providers) => {
  if (!r || !Object.keys(r).length) return 'Same as every stage';
  const p = r.provider ? providerName(providers?.find((x) => x.id === r.provider) ?? { id: r.provider }) : null;
  return [p, r.model, r.effort, r.mode, r.split ? 'wireframes drawn apart' : null].filter(Boolean).join(' · ') || 'Same as every stage';
};

export function targetText(target, kits) {
  if (!target) return 'Not shipped to';
  const device = kits?.devices?.find((d) => d.id === target.id);
  const states = (target.states ?? []).map((s) => device?.states.find((x) => x.id === s)?.label ?? s);
  return [states.length ? states.join(', ') : 'No state', target.min_os ? `from ${target.min_os}` : null].filter(Boolean).join(' · ');
}

function fields(base, draft) {
  const ids = [...new Set([...targetList(base), ...targetList(draft)].map((t) => t.id))];
  const stages = [...new Set([...ROUTED.map((r) => r.id), ...Object.keys(base.routing ?? {}), ...Object.keys(draft.routing ?? {})])];
  const checked = [...new Set([...Object.keys(base.checks?.folders ?? {}), ...Object.keys(draft.checks?.folders ?? {})])];
  return [
    { sec: 'about', path: ['name'], label: 'Name', say: text },
    // The folders, however playout.json names them: an older project's "repo" reads as one folder.
    { sec: 'about', path: ['merge_target'], label: 'Merge into', say: (v) => v || 'The branch the folder was on' },
    { sec: 'about', path: ['folders'], get: storedFolders, label: 'Code folders', say: (v) => (v?.length ? v.map((f) => `${f.label || 'no label'} (${f.path === '.' ? 'the project folder' : f.path})`).join(' · ') : 'None') },
    { sec: 'platforms', path: ['order'], label: 'Drawn first', say: (v, c) => (v ?? []).map((id) => targetName(id, c.kits)).join(', then '), common: true },
    ...ids.map((id) => ({ sec: 'platforms', path: ['targets', id], label: (c) => targetName(id, c.kits), say: (v, c) => targetText(v, c.kits) })),
    { sec: 'allowance', path: ['allowance', 'n'], label: 'Allowance', say: (v, c, s) => (v === undefined ? 'No limit' : isAgentTime(s.unit) ? formatMinutes(v) : `${v} ${s.unit ?? 'days'}`) },
    { sec: 'allowance', path: ['unit'], label: 'Sizing mode', say: (v) => (isAgentTime(v) ? 'Agent time' : text(v)) },
    { sec: 'allowance', path: ['allowance', 'route'], label: 'How the number was arrived at', say: (v) => routeName(v) ?? text(v) },
    { sec: 'allowance', path: ['allowance', 'basis'], label: 'Basis', say: text },
    { sec: 'allowance', path: ['allowance', 'by'], label: 'Set by', say: text, minor: true },
    { sec: 'allowance', path: ['allowance', 'on'], label: 'Set on', say: text, minor: true },
    { sec: 'allowance', path: ['allowance', 'default'], label: 'Still the default', say: (v) => (v ? 'Yes' : 'No'), minor: true },
    { sec: 'playbook', path: ['playbook', 'skipWhen'], label: 'Conditional skips', say: (v) => list(v?.map((rule) => `${byId(STEPS, rule.step)} when ${rule.when.replaceAll('-', ' ')}`)) },
    { sec: 'playbook', path: ['playbook', 'slots'], label: 'Detail profile slots', say: (v) => list(v?.map((slot) => slot.label)) },
    { sec: 'playbook', path: ['playbook', 'checklists'], label: 'Decision checklists', say: (v) => v ? plural(Object.keys(v).length, 'checklist') : 'Default' },
    { sec: 'playbook', path: ['playbook', 'maxLines'], label: 'Length limit', say: (v) => v ? `${v.spec ?? v.scenario} lines at ${v.width ?? 80} characters` : 'Off' },
    { sec: 'playbook', path: ['playbook', 'backingRules'], label: 'Backing rules', say: (v) => v?.length ? plural(v.length, 'rule') : 'Core seats only' },
    { sec: 'playbook', path: ['playbook', 'outputs'], label: 'Output mapping', say: (v) => v?.tracker || (v?.format === 'tracker-json' ? 'Tracker JSON' : v?.format === 'work-order-md' ? 'Work order Markdown' : 'Open format') },
    { sec: 'playbook', path: ['playbook', 'writingNotes'], label: 'Writing notes', say: (v) => v?.length ? plural(v.length, 'note') : 'None' },
    { sec: 'playbook', path: ['playbook', 'steps'], label: 'Steps', say: (v) => list(v?.map((id) => byId(STEPS, id))) },
    { sec: 'playbook', path: ['playbook', 'facts'], label: 'Facts to find', say: (v) => list(v?.map((id) => byId(FACT_KINDS, id))) },
    { sec: 'playbook', path: ['playbook', 'required_states'], label: 'Required states', say: (v) => list(v?.map((id) => byId(REQUIRED_STATES, id))) },
    { sec: 'playbook', path: ['playbook', 'signoff'], label: 'Sign-off areas', say: (v) => list(v?.map(flagName)) },
    { sec: 'playbook', path: ['playbook', 'template'], label: 'Spec template', say: templateName },
    { sec: 'playbook', path: ['playbook', 'words', 'slice'], label: 'Word for a slice', say: (v) => v || 'slice' },
    { sec: 'playbook', path: ['playbook', 'words', 'work order'], label: 'Word for a work order', say: (v) => v || 'work order' },
    { sec: 'playbook', path: ['playbook', 'acceptance'], label: 'Engineer accepts a hand-off', say: (v) => (v === false ? 'Off' : 'On') },
    { sec: 'playbook', path: ['playbook', 'inflight'], label: 'Work orders in flight', say: (v) => String(v ?? 2) },
    { sec: 'playbook', path: ['playbook', 'backers'], label: 'Who backs a version', say: (v) => list(v) },
    { sec: 'playbook', path: ['playbook', 'stop'], label: 'Stop and ask when', say: (v) => (v?.length ? v.join(' · ') : 'The built-in list only') },
    ...stages.map((id) => ({ sec: 'agents', path: ['routing', id], label: `${byId(ROUTED, id)} runs on`, say: (v, c) => routeText(v, c.providers) })),
    { sec: 'agents', path: ['review', 'agent'], label: 'Reviewing agent', say: (v) => (v === false ? 'Off' : 'On') },
    { sec: 'agents', path: ['review', 'after_build'], label: 'Review after every build', say: (v) => (v === false ? 'Off' : 'On') },
    { sec: 'agents', path: ['review', 'rounds'], label: 'Fix rounds', say: (v) => String(v ?? 2) },
    { sec: 'agents', path: ['research'], label: 'Research', say: (v) => (v === 'web' ? 'Search the web' : 'From memory') },
    { sec: 'checks', path: ['checks', 'build'], label: 'Build command', say: text },
    { sec: 'checks', path: ['checks', 'test'], label: 'Test command', say: text },
    { sec: 'checks', path: ['checks', 'screens'], label: 'Screenshot command', say: text },
    { sec: 'checks', path: ['checks', 'setup'], label: 'Setup command', say: text },
    ...checked.flatMap((label) => [
      { sec: 'checks', path: ['checks', 'folders', label, 'build'], label: `Build command in ${label}`, say: text },
      { sec: 'checks', path: ['checks', 'folders', label, 'test'], label: `Test command in ${label}`, say: text },
      { sec: 'checks', path: ['checks', 'folders', label, 'setup'], label: `Setup command in ${label}`, say: text },
    ]),
    { sec: 'checks', path: ['checks', 'allow'], label: 'Also allowed', say: (v) => list(v) },
    { sec: 'kits', path: ['kit'], label: 'Component kit', say: (v, c) => (v ? c.kits?.components?.find((k) => k.id === v)?.name ?? v : 'None') },
  ];
}

/** Compared as people mean it: an empty list, an empty string and an absent key are the same nothing. */
const norm = (v) => (v === '' || v === null || (Array.isArray(v) && !v.length) || (v && typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length) ? undefined : v);

/** The two values of one field, as compared. Target order only counts among targets both sides have. */
function sides(f, base, draft) {
  const get = f.get ?? ((s) => read(s, f.path));
  const a = get(base), b = get(draft);
  if (!f.common) return [a, b];
  return [a.filter((id) => b.includes(id)), b.filter((id) => a.includes(id))];
}

/**
 * What differs between two settings, one line per field:
 * [{ key, sec, label, before, after, minor, path }]. `context` is { kits, providers }.
 */
export function changes(base, draft, context = {}) {
  return fields(base, draft).flatMap((f) => {
    const [a, b] = sides(f, base, draft);
    if (equal(norm(a) ?? null, norm(b) ?? null)) return [];
    return [{
      key: f.path.join('.'), sec: f.sec, path: f.path, minor: f.minor,
      label: typeof f.label === 'function' ? f.label(context) : f.label,
      before: f.say(a, context, base), after: f.say(b, context, draft),
    }];
  });
}

/** Puts one field of `draft` back to what `base` says. A target comes back where it was. */
export function revert(base, draft, path) {
  const was = read(base, path);
  const back = path[0] === 'targets' && was && !read(draft, path);
  const sized = path[0] === 'unit' || (path[0] === 'allowance' && path[1] === 'n');
  const written = sized && draft.allowance?.basis === handBasis(draft); // the basis Playout wrote, not the person
  write(draft, path, was);
  // The folders come back as they were written, an older project's "repo" with them.
  if (path[0] === 'folders') write(draft, ['repo'], read(base, ['repo']));
  // the basis Playout wrote for a change by hand follows the number and mode back
  if (written) settleHand(base, draft);
  // undoing the last change of the allowance also takes back whose it had become
  if (path[0] === 'unit' || (path[0] === 'allowance' && ['n', 'basis', 'route'].includes(path[1]))) {
    for (const [key, value] of Object.entries(stampOf(base, draft, draft.allowance?.by, draft.allowance?.on))) write(draft, ['allowance', key], value);
  }
  if (!back) return;
  const order = read(base, ['order']);
  const now = read(draft, ['order']).filter((id) => id !== path[1]);
  const before = order.slice(0, order.indexOf(path[1])).filter((id) => now.includes(id)).at(-1);
  now.splice(before ? now.indexOf(before) + 1 : 0, 0, path[1]);
  write(draft, ['order'], now);
}

/** The pending changes of `draft` (made against `base`) applied to `next`, the file as it is now. */
export function rebase(base, draft, next) {
  const out = clone(next);
  for (const f of fields(base, draft)) {
    const [a, b] = sides(f, base, draft);
    if (!equal(a ?? null, b ?? null)) write(out, f.path, read(draft, f.path));
  }
  return out;
}

// ---------- checks before saving ----------

/**
 * What would make this save wrong: [{ sec, field, text }]. Only what the draft changed is held against it.
 * `field` names the item to change, as its control is marked on the page (data-block).
 */
export function problems(base, draft, context = {}) {
  const out = [];
  const bad = (sec, field, text) => out.push({ sec, field, text });
  if (!String(draft.name ?? '').trim()) bad('about', 'name', 'The project needs a name.');
  if (Array.isArray(draft.folders)) {
    for (const p of folderProblems(draft.folders)) bad('about', p.index === null ? 'folders' : `folder:${p.index}:${p.field}`, p.text);
  }
  const targets = targetList(draft);
  if (!targets.length) bad('platforms', 'targets', 'Pick at least one target the product ships to.');
  for (const t of targets) if (!t.states?.length) bad('platforms', `target:${t.id}`, `${targetName(t.id, context.kits)}: draw at least one state.`);
  const n = draft.allowance?.n;
  if (n !== undefined && !(Number.isFinite(n) && n > 0)) bad('allowance', 'allowance-n', 'The allowance is a number above zero.');
  const unfounded = basisProblem(base, draft);
  if (unfounded) bad('allowance', 'allowance-basis', unfounded);
  if (!String(draft.unit ?? 'days').trim()) bad('allowance', 'unit', 'The allowance needs a unit.');
  for (const key of ['build', 'test', 'screens']) {
    const cmd = draft.checks?.[key];
    if (cmd && cmd !== base.checks?.[key] && !PLAIN_COMMAND.test(cmd)) bad('checks', `check:${key}`, `The ${key === 'screens' ? 'screenshot' : key} command must be a plain command. Put the rest in a script and name the script.`);
  }
  for (const [label, commands] of Object.entries(draft.checks?.folders ?? {})) {
    for (const key of ['build', 'test']) {
      const cmd = commands?.[key];
      if (cmd && cmd !== base.checks?.folders?.[label]?.[key] && !PLAIN_COMMAND.test(cmd)) bad('checks', `check:${label}:${key}`, `The ${key} command in ${label} must be a plain command. Put the rest in a script and name the script.`);
    }
  }
  for (const cmd of draft.checks?.allow ?? []) {
    if (!base.checks?.allow?.includes(cmd) && !PLAIN_COMMAND.test(cmd)) bad('checks', `allow:${cmd}`, `"${cmd}" is not a plain command prefix.`);
  }
  // The server refuses any playout.json whose playbook fails its checks, so these hold the save too.
  for (const p of playbookProblems(draft.playbook)) bad('playbook', p.field, p.text);
  return out;
}

/**
 * What holds the playbook back: [{ field, text }], `field` the part it is marked on (data-block="playbook.<part>").
 * Messages that name the same part are said once.
 */
export function playbookProblems(playbook) {
  const val = validatePlaybook(playbook ?? {});
  // Custom checklist items have no inputs of their own: they are shown, and fixed, with the decision checklists.
  const shownAt = { 'playbook.checklistDefs': 'playbook.checklists' };
  const part = (path) => String(path).replace(/\[.*$/, '').split('.').slice(0, 2).join('.');
  const field = (path) => shownAt[part(path)] ?? part(path);
  return [...new Map(val.errors.map((e) => [e.msg, { field: field(e.path), text: e.msg }])).values()];
}

// ---------- the file ----------

/** JSON as a person would write it: anything short stays on one line. */
export function pretty(value, indent = '', lead = 0) {
  const flat = oneLine(value);
  if (indent && indent.length + lead + flat.length <= 100) return flat;
  if (!value || typeof value !== 'object') return flat;
  const inner = `${indent}  `;
  const rows = Array.isArray(value)
    ? value.map((v) => pretty(v, inner))
    : Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => `${JSON.stringify(k)}: ${pretty(v, inner, k.length + 4)}`);
  const [open, close] = Array.isArray(value) ? ['[', ']'] : ['{', '}'];
  return rows.length ? `${open}\n${rows.map((r) => inner + r).join(',\n')}\n${indent}${close}` : `${open}${close}`;
}

function oneLine(value) {
  if (Array.isArray(value)) return `[${value.map(oneLine).join(', ')}]`;
  if (value && typeof value === 'object') {
    const rows = Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => `${JSON.stringify(k)}: ${oneLine(v)}`);
    return rows.length ? `{ ${rows.join(', ')} }` : '{}';
  }
  return JSON.stringify(value) ?? 'null';
}

/** playout.json as it is saved. The server sends a team template's text along as `templateText`; it stays in its own file. */
export const fileText = ({ templateText, ...settings }) => `${pretty(settings)}\n`;
