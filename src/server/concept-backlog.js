// Make a backlog (PL-187): one agent run turns one concept's spec into backlog items, one per buildable slice, each
// naming the screens and data-el elements it covers with Gherkin scenarios from the spec. The proposal is the job's
// result and nothing is written while it is shown. On confirm, the items picked become rows at the end of the
// project's BACKLOG.md and Enhancement folders work/<ID>/ (item.md and a wireframe.html of the covered screens), with
// the next free IDs, in the backlog's own format (docs/REPOSITORY-FORMAT.md sections 2 to 4). Nothing is committed.
// Each item.md is checked against the format before anything is written (missingForm, its sections, one gherkin
// block per scenario section); the owner runs their own project check. Playout runs no project script here.
import fs from 'node:fs';
import path from 'node:path';

import { backlogSkeleton, idShape, idsIn, appendRows, prefixFor } from '../core/adopt.js';
import { AUTOPILOT_SHAPES, elementIds } from '../core/autopilot.js';
import { forbiddenHeadingWords, formatRules, itemSections, missingForm, nextId, parseBacklog } from '../core/backlog.js';
import { scanFolder } from './adopt.js';
import { conceptFolder } from './concept-change.js';
import { block, guide, steering } from './prompt.js';
import { needsFolder, setUpBacklogFolder } from './backlog-folder.js';
import { backlogFolder, revisionOf, writeRevised } from './repository.js';
import { askForShape, emit, recordRun, routeFor, summary, useCore } from './stage.js';
import { StoreError, localFeatureDir, readJson, readProject, readText, slugify, withProjectLock, writeFileAtomic, writeJson, writeTarget } from './store.js';

const MAX_SCENARIOS = 6;
const fail = (status, message) => { throw new StoreError(status, message); };
const plain = (text) => String(text ?? '').replace(/\u2014/g, '-').replace(/\r\n?/g, '\n').trim();
const oneLine = (text) => plain(text).replace(/\s+/g, ' ');
// Agent prose inside item.md: a heading or a code fence of its own would add a section or break a scenario block.
const prose = (text) => plain(text).replace(/`{3,}|~{3,}/g, '').replace(/^[ \t]*#{1,6}[ \t]+/gm, '');
// A step or name inside a gherkin fence: one line, no backticks.
const step = (text) => oneLine(text).replace(/`+/g, "'");
const esc = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * What a proposal gets wrong: an unknown screen or element, an empty scenario, an element no item covers, or a title
 * whose item.md heading would use a word the backlog's "How this works" forbids in headings (PL-206, formatRules).
 */
export function backlogProblems(value, screens, rules = { forbiddenHeadings: [] }) {
  const problems = [];
  const report = (p, msg) => problems.push({ path: p, msg });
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
  });
  const missed = [...new Set(screens.flatMap((s) => elementIds(s.html)))].filter((el) => !covered.has(el));
  if (missed.length && value.items.length) report('items', `every data-el belongs to an item; not covered: ${missed.join(', ')}`);
  return problems;
}

/** One scenario as Gherkin, two-space indented steps as this format's checkers read them. */
const gherkin = (s) => [
  `Scenario: ${step(s.name)}`,
  ...[['Given', s.given], ['When', s.when], ['Then', s.then]].flatMap(([word, steps]) => steps.map((text, i) => `  ${i ? 'And' : word} ${step(text).replace(/^(?:given|when|then|and)\s+/i, '')}`)),
].join('\n');
const fence = (scenarios) => ['```gherkin', scenarios.map(gherkin).join('\n\n'), '```'].join('\n');

/** item.md of an Enhancement in its full form (section 2): Desired behavior, Desired user experience and UI, Definition of done. */
export function itemText(id, item, { concept, screens, specFile, screensDir }) {
  const titles = item.screens.map((sid) => `${screens.find((s) => s.id === sid)?.title ?? sid} (\`${sid}\`)`);
  return [
    `# ${id}: ${oneLine(item.title)}`,
    '',
    'Enhancement',
    '',
    '## Desired behavior',
    '',
    prose(item.behavior),
    '',
    // Paths from the backlog folder's root: the concept's own spec, or the copy of it and its screens under docs/ (PL-215).
    `From the concept ${oneLine(concept.name)}, spec \`${specFile}\`${screensDir ? `, screens \`${screensDir}\`` : ''}.`,
    '',
    fence(item.scenarios.slice(0, 1)),
    '',
    '## Desired user experience and UI',
    '',
    prose(item.ui),
    '',
    `Screens: ${titles.join(', ')}. Elements (data-el): ${item.elements.map((e) => `\`${e}\``).join(', ')}. wireframe.html shows the screens as drawn, with these elements outlined.`,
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

/**
 * Where a concept's spec and screens go in a backlog folder that does not hold them (PL-215): docs/<concept>/, laid
 * out as the concept's own folder (spec.md, screens/<id>.html), so the folder alone has what its items are built from.
 * Item folders are removed when an item is done; the spec several items share outlives them, so it is not in work/.
 * A docs/<concept>/ that already holds exactly these files is used again; otherwise the next free docs/<concept>-<n>/
 * is made, so no file there is ever overwritten. Returns { rel, dir, files: [[name, text]], fresh }.
 */
function conceptDocs(root, found) {
  const files = [['spec.md', readText(path.join(found.folder, 'spec.md')) ?? ''], ...found.screens.filter((s) => s.html).map((s) => [`screens/${s.id}.html`, s.html])];
  const slug = slugify(found.concept.name, 'concept');
  for (let n = 1; n < 100; n++) {
    const rel = `docs/${n === 1 ? slug : `${slug}-${n}`}`;
    const dir = path.dirname(writeTarget(root, path.join(...rel.split('/'), 'spec.md')));
    if (!fs.existsSync(dir)) return { rel, dir, files, fresh: true };
    const same = (name, text) => { try { return fs.readFileSync(path.join(dir, ...name.split('/')), 'utf8') === text; } catch { return false; } };
    if (files.every(([name, text]) => same(name, text))) return { rel, dir, files, fresh: false };
  }
  return fail(409, `docs/ has no free folder for ${oneLine(found.concept.name)}'s spec, so nothing was written.`);
}

/** The format rules of the backlog Make a backlog writes to by default (the project's primary one), as its file declares them. */
function targetRules(projectDir) {
  try { return formatRules(readText(path.join(backlogFolder(readProject(projectDir)).dir, 'BACKLOG.md')) ?? ''); } catch { return formatRules(''); }
}

// ---------- the proposal, kept beside its job under $PLAYOUT_HOME (PL-206) ----------
// A proposal outlives a restart of the server: the job is in memory only, so its result is kept on this machine, never
// in the repository, as features/<id>/backlog-proposals/<job>.json: { job, n, by, at, result, written }.
const JOB_ID = /^[a-f0-9]{6,64}$/;
const proposalFile = (projectDir, featureId, job) => path.join(localFeatureDir(projectDir, featureId), 'backlog-proposals', `${job}.json`);

/** Keeps a finished proposal of job `job` (its `result`: { n, name, items }). */
export function keepProposal(projectDir, featureId, job, { by, result }) {
  if (!JOB_ID.test(job ?? '')) return;
  writeJson(proposalFile(projectDir, featureId, job), { job, n: result.n, by: by ?? null, at: new Date().toISOString(), result, written: null });
}

/** The kept proposal of job `job`, or null. */
export function keptProposal(projectDir, featureId, job) {
  if (!JOB_ID.test(job ?? '')) return null;
  return readJson(proposalFile(projectDir, featureId, job), null);
}

/** Notes that job `job`'s proposal was written as `ids`, so it is written once, across restarts too. */
export function markProposalWritten(projectDir, featureId, job, ids) {
  const kept = keptProposal(projectDir, featureId, job);
  if (kept) writeJson(proposalFile(projectDir, featureId, job), { ...kept, written: ids });
}

/** The proposal, as one agent run: { n, name, items }. Writes nothing. */
export async function proposeBacklog(ctx, { n }) {
  const started = Date.now();
  const found = conceptFolder(ctx.projectDir, ctx.featureId, n);
  if (!found) return { ok: false, error: 'There is no such concept.' };
  const { folder, concept, screens } = found;
  const spec = readText(path.join(folder, 'spec.md')) ?? '';
  if (!spec.trim()) return { ok: false, error: `${concept.name} has no spec yet, so there is nothing to make a backlog from.` };
  const core = await useCore(ctx);
  const rules = targetRules(ctx.projectDir);
  const route = routeFor(ctx, 'plan');
  emit(ctx, 'stage-start', 'backlog', `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
  ctx.onEvent?.({ type: 'status', stage: 'backlog', text: `Slicing ${concept.name} into backlog items` });
  const ask = await askForShape(ctx, {
    label: `backlog ${n}`, route, system: `${steering()}\n\n${guide('stages/backlog.md')}`, shape: AUTOPILOT_SHAPES.backlog,
    check: (value) => backlogProblems(value, screens, rules),
    prompt: [
      block('Brief', ctx.record.brief.text),
      block('Concept', { name: concept.name, pitch: concept.pitch, wedge: concept.wedge, screens: screens.map(({ id, title }) => ({ id, title })) }),
      ...screens.map((s) => block(`screen ${s.id}`, s.html)),
      block('spec', spec),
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
  const items = ask.value.items.map((item) => ({ ...item, title: oneLine(item.title) }));
  return { ok: true, result: { n: Number(n), name: concept.name, items } };
}

/**
 * Writes the items picked from a proposal into the project's backlog: rows at the end of BACKLOG.md (made in the
 * shared format when the folder has none) and one folder each. Writes only BACKLOG.md and work/<new ID>/. Returns
 * { repo, dir, items: [{ id, title }], setUp }.
 *
 * A project with no code folder (PL-215) first gets `folder` set up as its own (backlog-folder.js): made, with Git,
 * and saved as its code folder; a folder with files only with `confirm`. `setUp` says what was done: { created, moved }.
 * Every write goes through writeTarget, so none follows a link out of the folder.
 */
export function writeBacklog(projectDir, featureId, proposal, picked, { folder: typed, confirm = false, who, home, repo } = {}) {
  const items = picked.map((i) => proposal.items[i]);
  if (!items.length || items.some((x) => !x)) fail(400, 'Pick at least one proposed item.');
  const found = conceptFolder(projectDir, featureId, proposal.n);
  if (!found) fail(404, 'There is no such concept.');
  let project = readProject(projectDir);
  // Every item is checked before anything is made, a folder included.
  for (const item of items) {
    const why = formProblem(itemText('X-1', item, { concept: found.concept, screens: found.screens, specFile: 'spec.md' }), item);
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
  const rel = path.relative(folder.dir, path.join(found.folder, 'spec.md'));
  const inFolder = !rel.startsWith('..') && !path.isAbsolute(rel);
  return withProjectLock(project.dir, () => {
    // A spec outside the folder (a project that lived in Playout's home) is copied in with its screens, never named by
    // a path of this machine: an engineer or agent opening the folder alone has what each item is built from.
    const docs = inFolder ? null : conceptDocs(root, found);
    const specFile = docs ? `${docs.rel}/spec.md` : rel.split(path.sep).join('/');
    const screensDir = docs ? `${docs.rel}/screens/` : null;
    const before = fs.existsSync(file) ? fs.readFileSync(file) : null;
    const text = before ? before.toString('utf8') : backlogSkeleton(project.name || path.basename(folder.dir));
    const parsed = parseBacklog(text);
    if (parsed.readOnly || parsed.header < 0) fail(409, `BACKLOG.md cannot be changed until it is fixed: ${parsed.problems.join('; ')}.`);
    // The backlog's own format rules ("How this works"), before anything is written: an item its check would refuse is never made.
    const rules = formatRules(text);
    for (const item of items) {
      const banned = forbiddenHeadingWords(itemText('X-1', item, { concept: found.concept, screens: found.screens, specFile: 'spec.md' }), rules);
      if (banned.length) fail(409, `The item "${item.title}" has a heading with ${banned.join(', ')}, which ${folder.label}'s BACKLOG.md does not allow, so nothing was written. Press Make a backlog again.`);
    }
    // Every ID used before is skipped: rows, folders, and the backlog's Git history (contract section 2).
    const scan = scanFolder(folder.label, folder.dir);
    const shape = idShape(parsed.rows, prefixFor(project.name || folder.label));
    const used = [...parsed.rows.map((r) => r.id).filter(Boolean), ...scan.workIds, ...scan.historyIds, ...idsIn(text, shape.prefix)];
    const rows = [];
    const made = [];
    try {
      if (docs?.fresh) {
        made.push(docs.dir);
        for (const [name, text] of docs.files) writeFileAtomic(writeTarget(root, path.join(docs.rel, name)), text);
      }
      for (const item of items) {
        const id = nextId(shape.prefix, shape.width, used);
        used.push(id);
        const dir = path.dirname(writeTarget(root, path.join('work', id, 'item.md')));
        if (fs.existsSync(dir)) fail(409, `work/${id}/ is there already.`);
        const itemMd = itemText(id, item, { concept: found.concept, screens: found.screens, specFile, screensDir });
        if (formProblem(itemMd, item)) fail(500, `The item "${item.title}" did not come out in the backlog's format (${formProblem(itemMd, item)}), so nothing was written.`);
        fs.mkdirSync(dir, { recursive: true });
        made.push(dir);
        writeFileAtomic(path.join(dir, 'item.md'), itemMd);
        writeFileAtomic(path.join(dir, 'wireframe.html'), wireframeHtml(id, item, found.screens));
        rows.push({ id, title: item.title, type: 'Enhancement', status: parsed.vocabulary.waiting ?? 'Queued' });
      }
      const next = appendRows(text, rows);
      if (next === null) fail(409, 'BACKLOG.md cannot be changed until it is fixed.');
      writeRevised(project.dir, file, before ? revisionOf(before) : null, next);
    } catch (error) {
      for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
      throw error;
    }
    return { repo: folder.label, dir: folder.dir, items: rows.map(({ id, title }) => ({ id, title })), setUp };
  });
}
