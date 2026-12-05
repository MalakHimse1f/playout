// Refactor UI/UX (PL-196): what a refactor research run asks its workers for, the libraries it can take examples from,
// and how its findings become the refactor board (PL-197's board.json, docs/REPOSITORY-FORMAT.md section 5).
// Shared by the server run and the page, so both name things the same way.

/**
 * Where examples of other apps come from. Mobbin is recommended (Lane's subscription) and needs an access check before
 * research starts; web sources need nothing. `signup` and `connect` are pages the person opens: Playout never signs up,
 * signs in or pays for them.
 */
export const LIBRARIES = [
  { id: 'mobbin', name: 'Mobbin', recommended: true, checks: true,
    signup: 'https://mobbin.com/pricing', connect: 'https://docs.mobbin.com/mcp/build-an-integration',
    note: 'Real app flows with stable links. Its search needs a Pro, Team or Enterprise plan; a Free account only browses.' },
  { id: 'web', name: 'Web sources only', checks: false,
    note: 'Public galleries, walkthroughs and first-party guides.' },
];

export const libraryById = (id) => LIBRARIES.find((l) => l.id === id) ?? null;

/** The service name Playout reads the Mobbin connection under in the OS credential store. Never a token itself. */
export const MOBBIN_CREDENTIAL = 'Playout Mobbin';

/** What a failed access check means for the person, by the check's outcome. */
export const ACCESS_OUTCOMES = {
  connected: 'connected',
  'no-matches': 'connected, but the test search found nothing',
  unconfigured: 'not connected to Playout',
  expired: 'the connection was refused (signed out or expired)',
  plan: 'the plan does not include search',
  'rate-limit': 'too many requests just now',
  transport: 'could not be reached',
};

export const MAX_UPLOADS = 12;
export const MAX_APPS = 8;

const Source = { title: 'string', ref: 'string' };

/** The shapes of the run's agent calls. Stage names match guidance/stages/<name>.md. */
export const REFACTOR_SHAPES = {
  // Reads the code and says how to reach each state of the feature in the running app, for Playout to capture.
  capture: {
    // What the product is and its category, from its code: the examples are its direct competitors.
    'product?': 'string',
    viewport: { w: 'number', h: 'number' },
    states: [{
      id: 'id', title: 'string',
      'path?': 'string',
      'actions?': [{ do: ['enum', 'click', 'fill', 'press', 'wait'], 'target?': 'string', 'text?': 'string' }],
    }],
    'note?': 'string',
  },
  // How other apps do the feature: real apps, their ordered steps, where each was seen.
  examples: {
    apps: [{
      name: 'string', platform: 'string', what: 'string',
      source: { name: 'string', url: 'string' },
      steps: [{ title: 'string', 'page?': 'string', 'image?': 'string' }],
    }],
    sources: [Source],
  },
  // The accepted conventions for the feature, from guidelines and research.
  conventions: {
    patterns: [{ name: 'string', text: 'string', sources: [Source] }],
    sources: [Source],
  },
  // Compares the person's screens with the examples, as the step matrix the board shows (PL-212): the decision, the
  // shared steps as columns, each app's screen per step, and the few findings that matter most, each in its cell.
  compare: {
    markdown: 'string',
    question: 'string',
    takeaway: 'string',
    steps: [{ id: 'id', title: 'string', 'yours?': 'string' }],
    apps: [{ name: 'string', different: 'string', cells: [{ step: 'string', screen: 'string' }] }],
    findings: [{ id: 'id', text: 'string', app: 'string', step: 'string', 'arrow?': { app: 'string', step: 'string', 'label?': 'string' } }],
  },
};

/** The feature's brief, as the person said it. */
export function refactorBrief({ about, bothers }) {
  return [`Refactor the UI/UX of ${about.trim()}.`, bothers?.trim() ? `What bothers me: ${bothers.trim()}` : null,
    'Research how other apps do it, the accepted patterns, and where ours breaks convention.'].filter(Boolean).join('\n\n');
}

/** A short id from a name: letters, digits and dashes, as board ids must be. */
export const slugOf = (name, fallback = 'item') => String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || fallback;

/** Problems with a capture plan: ids unique, at most twelve states, sensible viewport. */
export function captureProblems(value) {
  const problems = [];
  const ids = value.states.map((s) => s.id);
  if (!value.states.length) problems.push({ path: 'states', msg: 'name at least one state to capture' });
  if (value.states.length > 12) problems.push({ path: 'states', msg: 'capture at most 12 states' });
  if (new Set(ids).size !== ids.length) problems.push({ path: 'states', msg: 'give every state its own id' });
  if (!(value.viewport.w >= 280 && value.viewport.w <= 2560 && value.viewport.h >= 400 && value.viewport.h <= 2000)) problems.push({ path: 'viewport', msg: 'use a viewport between 280x400 and 2560x2000' });
  return problems;
}

/**
 * How much the refactor board shows (PL-212, from docs/research/simple-board-*.md): the steps across, the reference apps
 * in the overview under "Yours", the findings and how long each is, and one arrow at most per finding. The research is
 * asked to keep to them; Playout trims what is over when it writes and when it reads board.json.
 *
 * Twelve words, not 24: a finding sits in the cell of its evidence, so it need not name its examples, and at Fit its
 * words are drawn at about 11 px. One short idea is what can be read there.
 */
export const BOARD_LIMITS = { steps: 6, apps: 3, findings: 3, words: 12 };

const words = (text) => String(text ?? '').trim().split(/\s+/).filter(Boolean);

/** A finding cut to the word limit, with an ellipsis when it was cut. */
export function shortText(text, max = BOARD_LIMITS.words) {
  const all = words(text);
  return all.length <= max ? all.join(' ') : `${all.slice(0, max).join(' ').replace(/[.,;:!?]+$/, '')}…`;
}

const YOURS = 'yours';
const isYours = (name) => String(name ?? '').trim().toLowerCase() === YOURS;

/**
 * Problems a comparison must not have: every step, screen, app and finding it names exists. `screens` are the person's
 * screen ids; `apps` maps each example app's name to its screen ids (s1, s2, ...).
 */
export function compareProblems(value, { screens, apps }) {
  const problems = [];
  const known = new Set(screens);
  const appScreens = new Map([...apps].map(([name, ids]) => [name.toLowerCase(), new Set(ids)]));
  const names = [...apps.keys()];
  const stepIds = value.steps.map((s) => s.id);
  const steps = new Set(stepIds);
  if (!value.steps.length) problems.push({ path: 'steps', msg: 'name the steps of the flow, in order' });
  if (steps.size !== stepIds.length) problems.push({ path: 'steps', msg: 'give every step its own id' });
  value.steps.forEach((s, i) => {
    if (s.yours && !known.has(s.yours)) problems.push({ path: `steps[${i}].yours`, msg: `name one of your screens: ${screens.join(', ')}` });
  });
  const listed = new Set();
  value.apps.forEach((a, i) => {
    const ids = appScreens.get(a.name.toLowerCase());
    if (!ids) return problems.push({ path: `apps[${i}].name`, msg: `only name apps from the examples: ${names.join(', ')}` });
    if (listed.has(a.name.toLowerCase())) problems.push({ path: `apps[${i}].name`, msg: 'list every app once' });
    listed.add(a.name.toLowerCase());
    a.cells.forEach((c, j) => {
      if (!steps.has(c.step)) problems.push({ path: `apps[${i}].cells[${j}].step`, msg: `name a step id: ${stepIds.join(', ')}` });
      if (!ids.has(c.screen)) problems.push({ path: `apps[${i}].cells[${j}].screen`, msg: `name one of ${a.name}'s screens: ${[...ids].join(', ')}` });
    });
  });
  const row = (name) => isYours(name) || appScreens.has(String(name).toLowerCase());
  const findingIds = value.findings.map((f) => f.id);
  if (new Set(findingIds).size !== findingIds.length) problems.push({ path: 'findings', msg: 'give every finding its own id' });
  value.findings.forEach((f, i) => {
    if (!row(f.app)) problems.push({ path: `findings[${i}].app`, msg: `say "Yours" or an app from the examples: ${names.join(', ')}` });
    if (!steps.has(f.step)) problems.push({ path: `findings[${i}].step`, msg: `name a step id: ${stepIds.join(', ')}` });
    if (f.arrow && (!row(f.arrow.app) || !steps.has(f.arrow.step))) problems.push({ path: `findings[${i}].arrow`, msg: 'point at a step of "Yours" or of an app from the examples, or leave the arrow out' });
  });
  return problems;
}

/**
 * Where a comparison is over the board's limits (BOARD_LIMITS), in words the agent can act on. The run asks once to
 * cut it down; what is still over is trimmed by boardWithinLimits.
 */
export function budgetProblems(value) {
  const problems = [];
  const L = BOARD_LIMITS;
  if (value.steps.length > L.steps) problems.push({ path: 'steps', msg: `use at most ${L.steps} steps: the ones the findings are about` });
  if (value.findings.length > L.findings) problems.push({ path: 'findings', msg: `keep the ${L.findings} findings that matter most, most important first; the rest go in markdown` });
  const featured = new Set(value.apps.slice(0, L.apps).map((a) => a.name.toLowerCase()));
  value.findings.forEach((f, i) => {
    const n = words(f.text).length;
    if (n > L.words) problems.push({ path: `findings[${i}].text`, msg: `say it in at most ${L.words} words (it has ${n}): one idea` });
    if (!isYours(f.app) && !featured.has(f.app.toLowerCase())) problems.push({ path: `findings[${i}].app`, msg: `put it on "Yours" or one of the first ${L.apps} apps: only they are on the board` });
    if (f.arrow && f.arrow.step === f.step && f.arrow.app.toLowerCase() === f.app.toLowerCase()) problems.push({ path: `findings[${i}].arrow`, msg: 'an arrow to its own cell adds nothing: leave it out' });
  });
  // An app's finding answers a problem of "Yours": it sits in that problem's column, so the two read as one comparison.
  const problemSteps = [...new Set(value.findings.filter((f) => isYours(f.app)).map((f) => f.step))];
  if (problemSteps.length) value.findings.forEach((f, i) => {
    if (!isYours(f.app) && !problemSteps.includes(f.step)) problems.push({ path: `findings[${i}].step`, msg: `put it in the step of the "Yours" finding it answers (${problemSteps.join(', ')}), so the two sit in one column` });
  });
  return problems;
}

/**
 * A board within BOARD_LIMITS, most important first: the first steps, rows past the first apps marked `more` (shown on
 * request, not in the overview), findings only on a step and a shown row, at most one per cell, cut to the word limit,
 * and at most one arrow per finding, to another shown cell. A cell is one screen per row and step, one with an image
 * when there is a choice; an app's screen with no image is left out of its cell (it stays in the row's flow) unless a
 * finding or an arrow is about it, so the matrix shows screens, not "Image missing". Used when the board is written
 * and when it is read.
 */
export function boardWithinLimits(board) {
  const L = BOARD_LIMITS;
  const steps = board.steps.slice(0, L.steps);
  const stepIds = new Set(steps.map((s) => s.id));
  let apps = 0;
  const rows = board.rows.map((r) => ({ ...r, more: r.kind !== 'yours' && ++apps > L.apps }));
  const shown = new Set(rows.filter((r) => !r.more).map((r) => r.id));
  const taken = new Set();
  const findings = [];
  for (const f of board.findings) {
    if (findings.length >= L.findings) break;
    if (!stepIds.has(f.step) || !shown.has(f.row)) continue;
    const at = `${f.row}/${f.step}`;
    if (taken.has(at)) continue;
    taken.add(at);
    findings.push({ ...f, text: shortText(f.text) });
  }
  const kept = new Set(findings.map((f) => f.id));
  const from = new Set();
  const arrows = board.arrows.filter((a) => {
    const f = findings.find((x) => x.id === a.from);
    if (!kept.has(a.from) || from.has(a.from) || !shown.has(a.to.row) || !stepIds.has(a.to.step)) return false;
    if (f.row === a.to.row && f.step === a.to.step) return false;
    from.add(a.from);
    return true;
  });
  const rowOf = new Map(rows.map((r) => [r.id, r]));
  const pictured = (c) => Boolean(rowOf.get(c.row).screens.find((s) => s.id === c.screen)?.image);
  const about = new Set([...findings.map((f) => `${f.row}/${f.step}`), ...arrows.map((a) => `${a.to.row}/${a.to.step}`)]);
  const chosen = new Map();
  for (const c of board.cells) {
    if (!stepIds.has(c.step) || !rowOf.has(c.row)) continue;
    const at = `${c.row}/${c.step}`;
    const was = chosen.get(at);
    if (!was || (!pictured(was) && pictured(c))) chosen.set(at, c);
  }
  const cells = [...chosen.values()].filter((c) => pictured(c) || rowOf.get(c.row).kind === 'yours' || about.has(`${c.row}/${c.step}`))
    .map((c) => ({ row: c.row, step: c.step, screen: c.screen }));
  return { ...board, steps, rows, cells, findings, arrows };
}

/**
 * board.json from the run's findings (docs/REPOSITORY-FORMAT.md section 5): the decision, the steps as columns, the
 * person's screens as the "yours" row and one row per app (each with its whole flow), the screen of each row at each
 * step, and the findings in their cells. Apps are in the comparison's order, most relevant first.
 *
 * @param {{ about: string, updated: string, question?: string, takeaway?: string,
 *   yours: { id: string, title: string, image: string }[],
 *   apps: { name: string, source: { name: string, url: string }, different?: string,
 *     screens: { id: string, title: string, image: string|null, source: { name: string, url: string } }[] }[],
 *   steps: { id: string, title: string, yours?: string }[],
 *   order?: string[], cells?: { app: string, step: string, screen: string }[],
 *   findings: { id: string, text: string, app: string, step: string, arrow?: { app: string, step: string, label?: string } }[] }} input
 */
export function boardOf({ about, updated, question = '', takeaway = '', yours, apps, steps, order = [], cells = [], findings }) {
  const taken = new Set([YOURS]);
  const fresh = (base) => {
    let id = slugOf(base);
    for (let n = 2; taken.has(id); n++) id = `${slugOf(base).slice(0, 36)}-${n}`;
    taken.add(id);
    return id;
  };
  const rank = (name) => { const i = order.findIndex((o) => o.toLowerCase() === name.toLowerCase()); return i < 0 ? order.length : i; };
  const ranked = apps.map((a, i) => ({ a, i })).sort((x, y) => rank(x.a.name) - rank(y.a.name) || x.i - y.i).map((x) => x.a);
  const rowOf = new Map([[YOURS, YOURS]]);
  const rows = [{ id: YOURS, kind: 'yours', title: 'Yours', source: null, note: `Your ${about} today`, screens: yours.map((s) => ({ id: s.id, title: s.title, image: s.image, source: null })) }];
  for (const app of ranked) {
    const id = fresh(`app-${app.name}`);
    rowOf.set(app.name.toLowerCase(), id);
    rows.push({ id, kind: 'app', title: app.name, source: app.source, note: app.different ?? '', screens: app.screens.map((s) => ({ id: s.id, title: s.title, image: s.image, source: s.source })) });
  }
  const stepIds = new Map(steps.map((s) => [s.id, fresh(`step-${s.id}`)]));
  const out = [];
  for (const s of steps) if (s.yours) out.push({ row: YOURS, step: stepIds.get(s.id), screen: s.yours });
  for (const c of cells) {
    const row = rowOf.get(c.app.toLowerCase());
    if (row && stepIds.has(c.step)) out.push({ row, step: stepIds.get(c.step), screen: c.screen });
  }
  const rowFor = (name) => rowOf.get(String(name).trim().toLowerCase());
  const placed = findings.filter((f) => rowFor(f.app) && stepIds.has(f.step)).map((f) => ({ ...f, id: fresh(`finding-${f.id}`) }));
  const board = {
    title: `Refactor ${about}`, about, updated, question, takeaway,
    steps: steps.map((s) => ({ id: stepIds.get(s.id), title: s.title })),
    rows,
    cells: out,
    findings: placed.map((f) => ({ id: f.id, text: f.text, row: rowFor(f.app), step: stepIds.get(f.step) })),
    arrows: placed.filter((f) => f.arrow && rowFor(f.arrow.app) && stepIds.has(f.arrow.step))
      .map((f) => ({ id: fresh(`${f.id}-arrow`), from: f.id, to: { row: rowFor(f.arrow.app), step: stepIds.get(f.arrow.step) }, label: f.arrow.label ?? '' })),
  };
  return boardWithinLimits(board);
}

/**
 * At least three apps, from at least two places: Mobbin counts as one, and each web gallery or site as another.
 * `sources: false` checks the count alone: the run asks once more for a second source, and does not fail without one.
 */
export function exampleProblems(value, { mobbinApps = 0, sources = true } = {}) {
  const problems = [];
  if (value.apps.length + mobbinApps < 3) problems.push({ path: 'apps', msg: 'find at least three real apps' });
  if (!sources) return problems;
  const hosts = new Set(value.apps.map((a) => { try { return new URL(a.source.url).hostname.replace(/^www\./, ''); } catch { return a.source.name.toLowerCase(); } }));
  if (hosts.size + (mobbinApps ? 1 : 0) < 2) problems.push({ path: 'apps', msg: 'draw the apps from at least two sources (galleries, help centers or teardowns), not one' });
  return problems;
}
