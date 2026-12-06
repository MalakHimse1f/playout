// Backlog items (PL-187, PL-528): the shared machinery every route's Backlog step uses, and the concept's source.
//
// A proposal is made first and nothing is written while it is shown. For a concept, one agent run turns one concept's
// spec into backlog items, one per buildable slice, each naming the screens and data-el elements it covers with Gherkin
// scenarios from the spec and its scope (size, what it waits on, assumptions, what is not in it). A feature's items
// come from its spec instead (src/server/backlog-items.js), through the same proposal file, edit and write.
//
// On confirm, the items kept become rows of the project's BACKLOG.md, each at its place (src/core/adopt.js insertRows:
// above the finished rows, in a categorized backlog at its category's place), and Enhancement folders work/<ID>/
// (item.md and a wireframe.html of the covered screens), with the next free IDs, in the backlog's own format
// (docs/REPOSITORY-FORMAT.md sections 2 to 4): in a backlog with a Category column each item.md carries the Category,
// Blocks, Serves and Changes lines. Nothing is committed. Each item.md is checked against the format before anything
// is written; the owner runs their own project check. Playout runs no project script here.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { backlogSkeleton, idShape, idsIn, insertRows, prefixFor } from '../core/adopt.js';
import { AUTOPILOT_SHAPES, elementIds } from '../core/autopilot.js';
import { forbiddenHeadingWords, formatRules, itemSections, missingForm, nextId, parseBacklog } from '../core/backlog.js';
import { assumptionLine, heldBy, pickAssumptions, runAssumptions, sentence, sizeIn, sizeText } from '../core/backlog-items.js';
import { estimateSlice, isAgentTime } from '../core/sizing.js';
import { scanFolder } from './adopt.js';
import { autopilotDir } from './autopilot.js';
import { conceptFolder } from './concept-change.js';
import { block, guide, steering } from './prompt.js';
import { needsFolder, setUpBacklogFolder } from './backlog-folder.js';
import { backlogFolder, revisionOf, writeRevised } from './repository.js';
import { askForShape, emit, recordRun, routeFor, summary, useCore } from './stage.js';
import { StoreError, localFeatureDir, readJson, readProject, readRecord, readText, saveRecord, slugify, withProjectLock, writeFileAtomic, writeJson, writeTarget } from './store.js';

export const MAX_SCENARIOS = 6;
const fail = (status, message) => { throw new StoreError(status, message); };
const plain = (text) => String(text ?? '').replace(/\u2014/g, '-').replace(/\r\n?/g, '\n').trim();
const oneLine = (text) => plain(text).replace(/\s+/g, ' ');
// Agent prose inside item.md: a heading or a code fence of its own would add a section or break a scenario block. A
// line of only = or - under text makes that text a heading too (setext), so such a line is dropped.
const prose = (text) => plain(text).replace(/`{3,}|~{3,}/g, '').replace(/^[ \t]*#{1,6}[ \t]+/gm, '').replace(/^[ \t]*(?:=+|-+)[ \t]*$/gm, '');
// A step or name inside a gherkin fence: one line, no backticks.
const step = (text) => oneLine(text).replace(/`+/g, "'");
const esc = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const short = (text) => crypto.createHash('sha256').update(String(text ?? '')).digest('hex').slice(0, 7);

/**
 * What a proposal gets wrong: an unknown screen or element, an empty scenario, an element no item covers, or a title
 * whose item.md heading would use a word the backlog's "How this works" forbids in headings (PL-206, formatRules).
 */
export function backlogProblems(value, screens, rules = { forbiddenHeadings: [] }, scope = {}) {
  const problems = [];
  const report = (p, msg) => problems.push({ path: p, msg });
  scopeProblems(value, scope, report);
  if (!value.items.length) report('items', 'propose at least one item');
  const covered = new Set();
  value.items.forEach((item, i) => {
    const at = `items[${i}]`;
    if (!oneLine(item.title) || /\|/.test(item.title) || oneLine(item.title).length > 100) report(`${at}.title`, 'a title of up to 100 characters with no "|"');
    const banned = forbiddenHeadingWords(`# ${oneLine(item.title)}`, rules);
    if (banned.length) report(`${at}.title`, `this backlog allows no heading with the word${banned.length > 1 ? 's' : ''} ${banned.join(', ')}; retitle "${oneLine(item.title)}" without ${banned.length > 1 ? 'them' : 'it'}`);
    const own = screens.filter((s) => item.screens.includes(s.id));
    for (const id of item.screens) if (!screens.some((s) => s.id === id)) report(`${at}.screens`, `"${id}" is not a screen of this concept; use ${screens.map((s) => s.id).join(', ')}`);
    if (!own.length) report(`${at}.screens`, 'name at least one screen it builds');
    const ids = new Set(own.flatMap((s) => elementIds(s.html)));
    for (const el of item.elements) { if (ids.has(el)) covered.add(el); else report(`${at}.elements`, `"${el}" is not a data-el on its screens (${item.screens.join(', ')})`); }
    if (!item.scenarios.length) report(`${at}.scenarios`, 'give at least one scenario from the spec');
    // ponytail: six scenarios is "one focused change"; a real Opus run put twelve in one item before this.
    if (item.scenarios.length > MAX_SCENARIOS) report(`${at}.scenarios`, `at most ${MAX_SCENARIOS} scenarios per item; split "${oneLine(item.title)}" into smaller slices`);
    item.scenarios.forEach((s, j) => {
      if (!oneLine(s.name) || ['given', 'when', 'then'].some((k) => !s[k].length || s[k].some((step) => !oneLine(step)))) report(`${at}.scenarios[${j}]`, 'a name and at least one given, when and then step, none empty');
    });
    // PL-528: an item waits only on an item before it, named by its title.
    for (const title of item.waits_on ?? []) {
      const at2 = value.items.findIndex((x) => oneLine(x.title) === oneLine(title));
      if (at2 < 0 || at2 >= i) report(`${at}.waits_on`, `"${oneLine(title)}" is not the title of an item before this one`);
    }
  });
  const missed = [...new Set(screens.flatMap((s) => elementIds(s.html)))].filter((el) => !covered.has(el));
  if (missed.length && value.items.length) report('items', `every data-el belongs to an item; not covered: ${missed.join(', ')}`);
  return problems;
}

/**
 * What an agent's scope gets wrong (PL-222), for either route: an assumption named by an id `assumed` does not list,
 * one that needs a decision placed in no item, a size not in the team's unit. `scope`: { assumed, unit }; with agent
 * time, or no unit (a feature, which Playout sizes from its plan or Scope), any size goes.
 */
export function scopeProblems(value, { assumed = [], unit = null } = {}, report) {
  const ids = assumed.map((a) => a.id);
  (value.items ?? []).forEach((item, i) => {
    for (const id of item.assumptions ?? []) {
      if (!ids.includes(oneLine(id))) report(`items[${i}].assumptions`, ids.length ? `"${oneLine(id)}" is not an id of assumed; name them as ${ids.join(', ')}` : `nothing is assumed, so name no assumption ("${oneLine(id)}")`);
    }
    if (unit && !isAgentTime(unit) && sizeIn(item.size, unit) === null) report(`items[${i}].size`, `size it in ${unit}, as "1 ${unit.replace(/s$/, '')}" or "2 ${unit}", not "${oneLine(item.size)}"`);
  });
  for (const a of assumed.filter((x) => x.disposition === 'decision')) {
    if ((value.items ?? []).length && !value.items.some((item) => (item.assumptions ?? []).map(oneLine).includes(a.id))) report('items', `${a.id} needs a decision and changes the build; name it on the items it changes`);
  }
}

/**
 * An agent's item as the item list keeps it (src/core/backlog-items.js): its scope, `waits` as indexes. PL-222: its
 * assumptions are the ones it names from `assumed` (by id), with their owner and disposition; `exclusions` (what the
 * whole spec leaves out) head every item's Not in this item; `size(item, i)` gives its size in the team's unit.
 */
export function fromAgent(items, { assumed = [], exclusions = [], size = (item) => oneLine(item.size) } = {}) {
  return items.map((item, i) => ({
    title: oneLine(item.title),
    behavior: item.behavior,
    ui: item.ui,
    screens: item.screens,
    elements: item.elements,
    scenarios: item.scenarios,
    size: size(item, i),
    waits: (item.waits_on ?? []).map((title) => items.findIndex((x) => oneLine(x.title) === oneLine(title))).filter((j) => j >= 0),
    assumptions: pickAssumptions(item.assumptions, assumed),
    notIn: [...new Set([...exclusions, ...(item.not_in ?? [])].map(oneLine).filter(Boolean))],
  }));
}

/** One scenario as Gherkin, two-space indented steps as this format's checkers read them. */
const gherkin = (s) => [
  `Scenario: ${step(s.name)}`,
  ...[['Given', s.given], ['When', s.when], ['Then', s.then]].flatMap(([word, steps]) => steps.map((text, i) => `  ${i ? 'And' : word} ${step(text).replace(/^(?:given|when|then|and)\s+/i, '')}`)),
].join('\n');
const fence = (scenarios) => ['```gherkin', scenarios.map(gherkin).join('\n\n'), '```'].join('\n');

/**
 * The header lines after the type line in a categorized backlog (section 2): Category, Blocks (the items written with
 * it that wait on it), Serves (the feature or concept it comes from) and Changes (its one screen's region, else the
 * flow it belongs to).
 */
function headerLines({ category, blocks = [], serves, changes }) {
  return [`Category: ${category}`, ...(blocks.length ? [`Blocks: ${blocks.join(', ')}`] : []), `Serves: ${oneLine(serves).replace(/:/g, ' ')}`, `Changes: ${changes}`];
}

/**
 * The scope lines inside Desired behavior (PL-528): the five a card shows, as a list a reader of the folder sees.
 * PL-222: each assumption with its owner and disposition, and the spec as a link (from work/<ID>/item.md) to the copy
 * made at that revision, which a later edit of the spec does not change.
 */
function scopeText({ size, waits, assumptions, notIn, revision, spec }) {
  const link = spec ? ` ([${spec}](../../${spec.split('/').map(encodeURIComponent).join('/')}), the spec as it was at this revision)` : '';
  return [
    'Scope:',
    '',
    `- Size: ${oneLine(prose(size)) || 'not sized'}`,
    `- Waits on: ${waits.length ? waits.map((w) => oneLine(prose(w))).join(', ') : 'nothing, it works on its own'}`,
    ...(assumptions?.length ? ['- Assumptions:', ...assumptions.map((a) => `  - ${oneLine(prose(assumptionLine(a)))}`)] : ['- Assumptions: none']),
    ...(!notIn?.length ? ['- Not in this item: nothing named'] : notIn.length > 1 && notIn.some(sentence)
      ? ['- Not in this item:', ...notIn.map((x) => `  - ${oneLine(prose(x))}`)]
      : [`- Not in this item: ${notIn.map((x) => oneLine(prose(x))).join(', ')}`]),
    `- Spec revision: ${oneLine(revision) || 'not known'}${link}`,
  ].join('\n');
}

/** The question an assumption that needs a decision asks, as one line ending in "?". */
/** An open question's text asks up to its last "?" and may go on with what the spec does now: `{ asked, now }`. */
const askedIn = (text) => {
  const t = oneLine(prose(text));
  const end = t.lastIndexOf('?');
  return end < 0 ? null : { asked: t.slice(0, end + 1), now: t.slice(end + 1).trim() || null };
};
const questionOf = (a) => {
  if (a.question) {
    const q = oneLine(prose(a.question)).replace(/[.!]+$/, '');
    return /\?$/.test(q) ? q : `${q}?`;
  }
  const open = askedIn(a.text);
  if (open) return open.asked;
  const q = oneLine(prose(a.text)).replace(/[.!]+$/, '');
  return `Is this right: ${q.charAt(0).toLowerCase()}${q.slice(1)}?`;
};
const headingOf = (q) => (q.length <= 90 ? q : `${q.slice(0, 89).replace(/[\s,;:]+\S*$/, '')}…`);
const stop = (s) => `${s}${/[.!?]$/.test(s) ? '' : '.'}`;

/**
 * decisions/D-NN.md for an assumption that holds item `title` (PL-222, docs/REPOSITORY-FORMAT.md section 3): the
 * question, the assumption kept as the default or another answer the owner gives, recommending the default the spec
 * and screens were made with. Open, so the item stays Needs decision until it is answered.
 */
export function assumptionDecision(name, a, title) {
  const said = oneLine(prose(a.answer ?? a.text));
  const q = questionOf(a);
  const open = a.question ? null : askedIn(a.text);
  const keep = a.answer ? `Keep the assumption. ${stop(said)}`
    : open ? (open.now ? `Keep what the spec does now. ${stop(open.now)}` : 'Build it as the spec and screens show.')
      : `Keep the assumption. ${stop(said)}`;
  return [
    `# ${name}: ${headingOf(q)}`, '', 'Status: Open', '',
    '## Question', '',
    `${q} ${a.answer ? `Assumed: ${stop(said)} ` : open?.now ? `The spec now: ${stop(open.now)} ` : ''}Owner: ${oneLine(prose(a.owner)) || 'the owner'}. "${oneLine(prose(title))}" is held as Needs decision until this is answered.`, '',
    '## Options', '',
    `- A: ${keep} The item is built as written.`,
    '- B: Another answer. The owner writes what to build instead, and the item\'s scenarios change to match before it is built.', '',
    `Recommendation: A. ${a.why ? `${oneLine(prose(a.why)).replace(/[.!]+$/, '')}.` : 'It is what the spec and screens were made with.'}`, '',
    '## Answer', '',
  ].join('\n');
}

/**
 * item.md of an Enhancement in its full form (section 2): Desired behavior, Desired user experience and UI, Definition
 * of done. `from`: the line naming its source (a concept's by default); `header` and `scope` (PL-528) when known.
 */
export function itemText(id, item, { concept, screens, specFile, screensDir, from, header, scope }) {
  const titles = item.screens.map((sid) => `${screens.find((s) => s.id === sid)?.title ?? sid} (\`${sid}\`)`);
  const elements = item.elements?.length ? ` Elements (data-el): ${item.elements.map((e) => `\`${e}\``).join(', ')}.` : '';
  const shown = titles.length
    ? `Screens: ${titles.join(', ')}.${elements} wireframe.html shows the screens as drawn${elements ? ', with these elements outlined' : ''}.`
    : 'No screen is drawn for it yet. wireframe.html lists its scenarios until Layout draws them.';
  // PL-222: an item held by an assumption starts with its question, as a Needs decision item does.
  const held = scope ? heldBy(item) : [];
  return [
    `# ${id}: ${oneLine(item.title)}`,
    '',
    'Enhancement',
    ...(header ? headerLines(header) : []),
    '',
    '## Desired behavior',
    '',
    ...held.map((a, i) => `Needs decision: ${questionOf(a)} Owner: ${oneLine(prose(a.owner)) || 'the owner'}. Answer it in decisions/D-${String(i + 1).padStart(2, '0')}.md before this item is built.\n`),
    prose(item.behavior),
    '',
    // Paths from the backlog folder's root: the concept's own spec, or the copy of it and its screens under docs/ (PL-215).
    from ?? `From the concept ${oneLine(concept.name)}, spec \`${specFile}\`${screensDir ? `, screens \`${screensDir}\`` : ''}.`,
    '',
    ...(scope ? [scopeText(scope), ''] : []),
    fence(item.scenarios.slice(0, 1)),
    '',
    '## Desired user experience and UI',
    '',
    ...(prose(item.ui) ? [prose(item.ui), ''] : []),
    shown,
    '',
    '## Definition of done',
    '',
    fence(item.scenarios),
    '',
  ].join('\n');
}

const SECTIONS = ['Desired behavior', 'Desired user experience and UI', 'Definition of done'];
/** Why an item.md is not in the Enhancement form exactly as written, or null: its sections, and one gherkin block with every scenario. */
export function formProblem(text, item) {
  const missing = missingForm('Enhancement', text, ['item.md', 'wireframe.html']);
  if (missing.length) return `missing ${missing.join(', ')}`;
  const sections = itemSections(text);
  if (sections.map((x) => x.heading).join('\n') !== SECTIONS.join('\n')) return 'its sections are not exactly Desired behavior, Desired user experience and UI, Definition of done';
  const done = sections[2].text;
  if ((text.match(/^```/gm) ?? []).length !== 4 || (done.match(/^Scenario: /gm) ?? []).length !== item.scenarios.length) return 'its scenarios do not read back as written';
  return null;
}

/** wireframe.html: the item's screens as the concept drew them, each in a script-free frame, its elements outlined. */
export function wireframeHtml(id, item, screens) {
  const outline = `<style>${item.elements.map((e) => `[data-el="${e.replace(/["\\]/g, '')}"]`).join(',') || '[data-po-none]'}{outline:2px solid #2f6fed!important;outline-offset:2px}</style>`;
  const frames = item.screens.map((sid) => screens.find((s) => s.id === sid)).filter(Boolean).map((s) => {
    const html = plain(s.html).replace(/<\/head>/i, `${outline}</head>`);
    return `<figure><figcaption>${esc(s.title)}</figcaption><iframe sandbox="" title="${esc(s.title)}" srcdoc="${esc(html.includes(outline) ? html : outline + html)}"></iframe></figure>`;
  });
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(`${id} ${oneLine(item.title)}`)}</title><style>body{font:14px -apple-system,system-ui,sans-serif;background:#f4f4f4;color:#222;margin:24px}.row{display:flex;gap:24px;flex-wrap:wrap}figure{margin:0}figcaption{font-weight:600;margin:0 0 8px}iframe{width:393px;height:852px;border:2px solid #444;border-radius:28px;background:#fff}</style></head><body><p><b>${esc(oneLine(item.title))}</b></p><div class="row">${frames.join('')}</div></body></html>\n`;
}

/** wireframe.html of an item with no drawn screen: one grayscale frame listing what it builds, until Layout draws it. */
export function undrawnHtml(id, item) {
  const rows = item.scenarios.map((s) => `<li>${esc(oneLine(s.name))}</li>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(`${id} ${oneLine(item.title)}`)}</title><style>body{font:14px -apple-system,system-ui,sans-serif;background:#f4f4f4;color:#222;margin:24px}.f{background:#fff;border:1px solid #bbb;border-radius:10px;max-width:640px;padding:16px}.label{font:600 12px ui-monospace,monospace;color:#555}</style></head><body><p class="label">Not drawn yet: Layout draws these screens when this slice is the one being built</p><div class="f"><p><b>${esc(oneLine(item.title))}</b></p><ul>${rows}</ul></div></body></html>\n`;
}

/**
 * Where a source's spec (and screens) go in a backlog folder that does not hold them (PL-215): docs/<slug>/, so the
 * folder alone has what its items are built from. Item folders are removed when an item is done; the spec several
 * items share outlives them, so it is not in work/. A docs/<slug>/ that already holds exactly these files is used
 * again; otherwise the next free docs/<slug>-<n>/ is made, so no file there is ever overwritten.
 * Returns { rel, dir, files: [[name, text]], fresh }.
 */
function docsFor(root, name, files) {
  const slug = slugify(name, 'concept');
  for (let n = 1; n < 100; n++) {
    const rel = `docs/${n === 1 ? slug : `${slug}-${n}`}`;
    const dir = path.dirname(writeTarget(root, path.join(...rel.split('/'), 'spec.md')));
    if (!fs.existsSync(dir)) return { rel, dir, files, fresh: true };
    const same = (file, text) => { try { return fs.readFileSync(path.join(dir, ...file.split('/')), 'utf8') === text; } catch { return false; } };
    if (files.every(([file, text]) => same(file, text))) return { rel, dir, files, fresh: false };
  }
  return fail(409, `docs/ has no free folder for ${oneLine(name)}'s spec, so nothing was written.`);
}

/**
 * A concept as a source of items: its name, screens, spec and how an item names them and draws its wireframe.
 * Every source has this shape (src/server/backlog-items.js makes a feature's): { name, screens, specPath, docsFiles(),
 * from(specFile, screensDir), wireframe(id, item) }.
 */
export function conceptSource(projectDir, featureId, n) {
  const found = conceptFolder(projectDir, featureId, n);
  if (!found) return null;
  const specPath = path.join(found.folder, 'spec.md');
  return {
    name: found.concept.name,
    screens: found.screens,
    specPath,
    docsFiles: () => [['spec.md', readText(specPath) ?? ''], ...found.screens.filter((s) => s.html).map((s) => [`screens/${s.id}.html`, s.html])],
    from: (specFile, screensDir) => `From the concept ${oneLine(found.concept.name)}, spec \`${specFile}\`${screensDir ? `, screens \`${screensDir}\`` : ''}.`,
    wireframe: (id, item) => wireframeHtml(id, item, found.screens),
  };
}

/** The format rules of the backlog items are written to by default (the project's primary one), as its file declares them. */
export function targetRules(projectDir) {
  try { return formatRules(readText(path.join(backlogFolder(readProject(projectDir)).dir, 'BACKLOG.md')) ?? ''); } catch { return formatRules(''); }
}

// ---------- the proposal, kept beside its job under $PLAYOUT_HOME (PL-206) ----------
// A proposal outlives a restart of the server: the job is in memory only, so its result is kept on this machine, never
// in the repository, as features/<id>/backlog-proposals/<job>.json:
// { job, n, by, at, route, revision, result, dropped, written, discarded }. PL-528: the Backlog step edits it there
// (`result.items`, `dropped`) until it is written once, or discarded.
const JOB_ID = /^[a-f0-9]{6,64}$/;
const proposalDir = (projectDir, featureId) => path.join(localFeatureDir(projectDir, featureId), 'backlog-proposals');
const proposalFile = (projectDir, featureId, job) => path.join(proposalDir(projectDir, featureId), `${job}.json`);

/** Keeps a finished proposal of job `job` (its `result`: { n?, name, items }), made by `route` from spec `revision`. */
export function keepProposal(projectDir, featureId, job, { by, result, route = 'concept', revision = null }) {
  if (!JOB_ID.test(job ?? '')) return;
  writeJson(proposalFile(projectDir, featureId, job), { job, n: result.n ?? null, by: by ?? null, at: new Date().toISOString(), route, revision, result, dropped: [], written: null });
}

/** The kept proposal of job `job`, or null. */
export function keptProposal(projectDir, featureId, job) {
  if (!JOB_ID.test(job ?? '')) return null;
  return readJson(proposalFile(projectDir, featureId, job), null);
}

/** The feature's latest proposal that was not discarded (or, with `discarded`, its latest at all), or null: what its Backlog step shows. */
export function latestProposal(projectDir, featureId, { discarded = false } = {}) {
  let names = [];
  try { names = fs.readdirSync(proposalDir(projectDir, featureId)).filter((n) => /^[a-f0-9]{6,64}\.json$/.test(n)); } catch { return null; }
  const kept = names.map((n) => readJson(path.join(proposalDir(projectDir, featureId), n), null)).filter((p) => p?.result?.items && (discarded || !p.discarded));
  return kept.sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] ?? null;
}

/** Saves a change to a kept proposal (an edit, a drop, its discarding) that is not written yet. */
export function changeProposal(projectDir, featureId, job, change) {
  const kept = keptProposal(projectDir, featureId, job);
  if (!kept || kept.discarded) fail(404, 'That proposal is gone. Propose the items again.');
  if (kept.written) fail(409, `This proposal is in the backlog already as ${kept.written.join(', ')}.`);
  const next = change(structuredClone(kept));
  writeJson(proposalFile(projectDir, featureId, job), next);
  return next;
}

/** Notes that job `job`'s proposal was written as `ids`, so it is written once, across restarts too. */
export function markProposalWritten(projectDir, featureId, job, ids) {
  const kept = keptProposal(projectDir, featureId, job);
  if (kept) writeJson(proposalFile(projectDir, featureId, job), { ...kept, written: ids });
}

/** The revision of concept n's spec: a short hash of its bytes, or null when it has none. */
export function conceptRevision(projectDir, featureId, n) {
  const found = conceptFolder(projectDir, featureId, n);
  const spec = found ? readText(path.join(found.folder, 'spec.md')) : null;
  return spec?.trim() ? short(spec) : null;
}

/** How the agent is asked to size items in the team's unit (PL-222); with agent time Playout sizes them itself. */
export const unitBlock = (unit) => (isAgentTime(unit)
  ? 'The team counts agent time; Playout works out each item\'s size, so give "size" as the scenarios and screens it builds, in a few words.'
  : `The team sizes in ${unit}. Give each "size" as a number of ${unit}, such as "1 ${unit.replace(/s$/, '')}" or "2 ${unit}", sized like the other items.`);

/**
 * A concept item's size in the team's unit (PL-222): the agent's number in a counted unit; with agent time, the
 * sizing model's estimate for its scenarios and screens, each concept item being built on its own.
 */
export function conceptItemSize(item, unit) {
  if (isAgentTime(unit)) return sizeText(estimateSlice({ scenarios: item.scenarios.length, screens: item.screens.length }).minutes.n, unit);
  const n = sizeIn(item.size, unit);
  return n === null ? oneLine(item.size) : sizeText(n, unit);
}

/**
 * The proposal, as one agent run: { n, name, items, revision, unit }. Writes nothing. PL-222: each item carries the
 * autopilot assumptions it names (owned by `by`, the person proposing), what the whole concept leaves out, and a size
 * in the team's unit.
 */
export async function proposeBacklog(ctx, { n, by }) {
  const started = Date.now();
  const found = conceptFolder(ctx.projectDir, ctx.featureId, n);
  if (!found) return { ok: false, error: 'There is no such concept.' };
  const { folder, concept, screens } = found;
  const spec = readText(path.join(folder, 'spec.md')) ?? '';
  if (!spec.trim()) return { ok: false, error: `${concept.name} has no spec yet, so there is nothing to make a backlog from.` };
  const core = await useCore(ctx);
  const rules = targetRules(ctx.projectDir);
  const assumed = runAssumptions(readJson(path.join(autopilotDir(ctx.projectDir, ctx.featureId), 'run.json'), null), { by });
  const unit = ctx.project?.settings?.unit ?? readProject(ctx.projectDir).settings?.unit ?? 'days';
  const route = routeFor(ctx, 'plan');
  emit(ctx, 'stage-start', 'backlog', `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
  ctx.onEvent?.({ type: 'status', stage: 'backlog', text: `Slicing ${concept.name} into backlog items` });
  const ask = await askForShape(ctx, {
    label: `backlog ${n}`, route, system: `${steering()}\n\n${guide('stages/backlog.md')}`, shape: AUTOPILOT_SHAPES.backlog,
    check: (value) => backlogProblems(value, screens, rules, { assumed, unit }),
    prompt: [
      block('Brief', ctx.record.brief.text),
      block('Concept', { name: concept.name, pitch: concept.pitch, wedge: concept.wedge, screens: screens.map(({ id, title }) => ({ id, title })) }),
      ...screens.map((s) => block(`screen ${s.id}`, s.html)),
      block('spec', spec),
      ...(assumed.length ? [block('assumed', assumed.map(({ id, question, answer }) => ({ id, question, answer })))] : []),
      block('size unit', unitBlock(unit)),
      ...(rules.forbiddenHeadings.length ? [block('backlog rules', `Each title becomes a heading. This backlog allows no heading with these words: ${rules.forbiddenHeadings.join(', ')}.`)] : []),
      block('output shape', core.describe(AUTOPILOT_SHAPES.backlog)),
    ].join('\n\n'),
  });
  const stopped = Boolean(ctx.signal?.aborted);
  const error = stopped ? null : ask.ok ? null : `No backlog was proposed: ${ask.errors.at(-1) ?? 'no reply'}.`;
  const entry = recordRun(ctx, { stage: 'backlog', started, asks: [ask], ok: ask.ok && !stopped, errors: error ? [error] : [] });
  emit(ctx, 'stage-end', 'backlog', summary(entry));
  if (stopped) return { ok: false, error: 'Stopped. Nothing was written.' };
  if (!ask.ok) return { ok: false, error };
  const items = fromAgent(ask.value.items, { assumed, exclusions: ask.value.out_of_scope ?? [], size: (item) => conceptItemSize(item, unit) });
  return { ok: true, result: { n: Number(n), name: concept.name, items, screens: screens.map(({ id, title }) => ({ id, title })), revision: short(spec), unit } };
}

/** An item's Changes line (section 2): its one screen's region, else the flow named by the item. */
const changesOf = (item, screens) => {
  const own = item.screens.map((id) => screens.find((s) => s.id === id)).filter(Boolean);
  const name = (text) => oneLine(text).replace(/\//g, ' ');
  return own.length === 1 ? `${name(own[0].title)}/screen` : `flow ${name(item.title)}`;
};

/**
 * Keeps on the feature's record the items it wrote (PL-528, docs/REPOSITORY-FORMAT.md section 7): `backlogItems`,
 * [{ repo, item, title, revision, scenarios (the spec scenario ids it builds), waits (IDs), at, by }], every write
 * appended, so the Backlog step lists them and nests each item's work orders inside it.
 */
function rememberWritten(projectDir, featureId, entries, who) {
  const record = readRecord(projectDir, featureId);
  const at = new Date().toISOString();
  const next = { ...record, backlogItems: [...(record.backlogItems ?? []), ...entries.map((e) => ({ ...e, at, by: who?.by ?? null }))], updated: at };
  saveRecord(projectDir, next, { at, by: who?.by ?? 'playout', seat: who?.seat ?? 'product', op: 'backlog-items', args: { items: entries.map((e) => e.item) } });
}

/**
 * Writes the items picked from a proposal into the project's backlog: each row at its place in BACKLOG.md (made in
 * the shared format when the folder has none) and one folder each. Writes only BACKLOG.md and work/<new ID>/, and
 * docs/<name>/ when the spec lives outside the folder. Returns { repo, dir, items: [{ id, title }], setUp }.
 *
 * `source` (conceptSource's shape) says where the items come from; a concept's by default, from `proposal.n`.
 * `category` is the row's category in a backlog with that column. A project with no code folder (PL-215) first gets
 * `folder` set up as its own (backlog-folder.js): made, with Git, and saved as its code folder; a folder with files
 * only with `confirm`. `setUp` says what was done: { created, moved }. Every write goes through writeTarget, so none
 * follows a link out of the folder.
 */
export function writeBacklog(projectDir, featureId, proposal, picked, { folder: typed, confirm = false, who, home, repo, source, category = 'New features' } = {}) {
  const items = picked.map((i) => proposal.items[i]);
  if (!items.length || items.some((x) => !x)) fail(400, 'Pick at least one proposed item.');
  const from = source ?? conceptSource(projectDir, featureId, proposal.n);
  if (!from) fail(404, 'There is no such concept.');
  let project = readProject(projectDir);
  // Every item is checked before anything is made, a folder included.
  const sample = (item) => itemText('X-1', item, { screens: from.screens, from: from.from('spec.md'), header: { category, blocks: ['X-2'], serves: from.name, changes: changesOf(item, from.screens) }, scope: { ...item, waits: [], revision: proposal.revision, spec: 'docs/x/spec.md' } });
  for (const item of items) {
    const why = formProblem(sample(item), item);
    if (why) fail(500, `The item "${item.title}" did not come out in the backlog's format (${why}), so nothing was written.`);
  }
  let setUp = null;
  if (needsFolder(project)) {
    if (typed === undefined || typed === null || typed === '') fail(400, 'Say where to save the backlog: "folder", the full path of a folder on this machine.');
    const { created, moved } = setUpBacklogFolder(projectDir, typed, { confirm, who, home });
    setUp = { created, moved };
    project = readProject(projectDir);
  }
  // PL-206: a project with code folders gets the backlog of the folder `repo` names, else its primary one (the first
  // the project page lists). The reply names it (`repo`).
  const folder = setUp ? backlogFolder(project) : backlogFolder(project, repo);
  // Paths are checked from the folder's real path: a link inside it (work/, BACKLOG.md's folder) is refused.
  const root = fs.realpathSync.native(folder.dir);
  const file = writeTarget(root, 'BACKLOG.md');
  return withProjectLock(project.dir, () => {
    // The spec is copied in with its screens, never named by a path of this machine: an engineer or agent opening the
    // folder alone has what each item is built from. PL-222: copied even when the spec lives in the folder, so the
    // item's link opens the spec as it was at the item's revision, whatever later edits do to the spec itself.
    const docs = docsFor(root, from.name, from.docsFiles());
    const specFile = `${docs.rel}/spec.md`;
    const screensDir = docs.files.length > 1 ? `${docs.rel}/screens/` : null;
    const before = fs.existsSync(file) ? fs.readFileSync(file) : null;
    const text = before ? before.toString('utf8') : backlogSkeleton(project.name || path.basename(folder.dir));
    const parsed = parseBacklog(text);
    if (parsed.readOnly || parsed.header < 0) fail(409, `BACKLOG.md cannot be changed until it is fixed: ${parsed.problems.join('; ')}.`);
    const categorized = parsed.columns.includes('Category');
    // The backlog's own format rules ("How this works"), before anything is written: an item its check would refuse is never made.
    const rules = formatRules(text);
    for (const item of items) {
      const banned = forbiddenHeadingWords(sample(item), rules);
      if (banned.length) fail(409, `The item "${item.title}" has a heading with ${banned.join(', ')}, which ${folder.label}'s BACKLOG.md does not allow, so nothing was written. Retitle it and write again.`);
    }
    // Every ID used before is skipped: rows, folders, and the backlog's Git history (contract section 2).
    const scan = scanFolder(folder.label, folder.dir);
    const shape = idShape(parsed.rows, prefixFor(project.name || folder.label));
    const used = [...parsed.rows.map((r) => r.id).filter(Boolean), ...scan.workIds, ...scan.historyIds, ...idsIn(text, shape.prefix)];
    // Each picked item's ID first, so an item names the IDs it waits on and the ones it blocks.
    const ids = new Map();
    for (const i of picked) { const id = nextId(shape.prefix, shape.width, used); used.push(id); ids.set(i, id); }
    const titleOf = (i) => (ids.has(i) ? `${ids.get(i)} ${oneLine(proposal.items[i].title)}` : `${oneLine(proposal.items[i]?.title ?? `item ${i + 1}`)} (not in this backlog)`);
    const rows = [];
    const made = [];
    const status = parsed.vocabulary.waiting ?? 'Queued';
    // PL-222: an item an assumption holds is written as Needs decision, with its question in decisions/D-NN.md.
    const needs = 'Needs decision';
    if (items.some((item) => heldBy(item).length) && !parsed.vocabulary.writable.includes(needs)) {
      fail(409, `${folder.label}'s BACKLOG.md has no ${needs} status, so an item held by an assumption cannot be written. Accept its assumptions as the default, or drop it.`);
    }
    try {
      if (docs.fresh) {
        made.push(docs.dir);
        for (const [name, body] of docs.files) writeFileAtomic(writeTarget(root, path.join(docs.rel, name)), body);
      }
      for (const i of picked) {
        const item = proposal.items[i];
        const id = ids.get(i);
        const dir = path.dirname(writeTarget(root, path.join('work', id, 'item.md')));
        if (fs.existsSync(dir)) fail(409, `work/${id}/ is there already.`);
        const blocks = picked.filter((j) => (proposal.items[j].waits ?? []).includes(i)).map((j) => ids.get(j));
        const itemMd = itemText(id, item, {
          screens: from.screens,
          from: from.from(specFile, screensDir),
          header: categorized ? { category, blocks, serves: from.name, changes: changesOf(item, from.screens) } : null,
          scope: { ...item, waits: (item.waits ?? []).map(titleOf), revision: proposal.revision, spec: specFile },
        });
        if (formProblem(itemMd, item)) fail(500, `The item "${item.title}" did not come out in the backlog's format (${formProblem(itemMd, item)}), so nothing was written.`);
        fs.mkdirSync(dir, { recursive: true });
        made.push(dir);
        writeFileAtomic(path.join(dir, 'item.md'), itemMd);
        writeFileAtomic(path.join(dir, 'wireframe.html'), item.screens.length ? from.wireframe(id, item) : undrawnHtml(id, item));
        const held = heldBy(item);
        held.forEach((a, n) => {
          const name = `D-${String(n + 1).padStart(2, '0')}`;
          writeFileAtomic(writeTarget(root, path.join('work', id, 'decisions', `${name}.md`)), assumptionDecision(name, a, item.title));
        });
        rows.push({ id, title: item.title, type: 'Enhancement', status: held.length ? needs : status, category, i, held: held.length });
      }
      const next = insertRows(text, rows);
      if (next === null) fail(409, 'BACKLOG.md cannot be changed until it is fixed.');
      writeRevised(project.dir, file, before ? revisionOf(before) : null, next);
    } catch (error) {
      for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
      throw error;
    }
    rememberWritten(projectDir, featureId, rows.map(({ id, title, i }) => ({
      repo: folder.label, item: id, title, revision: proposal.revision ?? null, spec: specFile,
      scenarios: proposal.items[i].scenarios.map((s) => s.id).filter(Boolean),
      waits: (proposal.items[i].waits ?? []).map((j) => ids.get(j)).filter(Boolean),
    })), who);
    return { repo: folder.label, dir: folder.dir, items: rows.map(({ id, title, status: s }) => ({ id, title, status: s })), setUp };
  });
}
