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
  // Compares the person's screens with the examples: patterns, convention breaks tied to screens, what each app does differently.
  compare: {
    markdown: 'string',
    patterns: [{ id: 'id', name: 'string', text: 'string', apps: ['string'] }],
    breaks: [{ id: 'id', text: 'string', screens: ['string'], 'pattern?': 'string', 'impact?': 'string' }],
    apps: [{ name: 'string', different: 'string' }],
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

/** Problems with a comparison: every break names screens the person has, every pattern and app is known. */
export function compareProblems(value, { screens, apps }) {
  const problems = [];
  const known = new Set(screens);
  const names = new Set(apps.map((a) => a.toLowerCase()));
  value.breaks.forEach((b, i) => {
    const unknown = b.screens.filter((s) => !known.has(s));
    if (screens.length && !b.screens.length) problems.push({ path: `breaks[${i}].screens`, msg: `name the screens it is about, from: ${screens.join(', ')}` });
    if (unknown.length) problems.push({ path: `breaks[${i}].screens`, msg: `only name screens from: ${screens.join(', ')}` });
    if (b.pattern && !value.patterns.some((p) => p.id === b.pattern)) problems.push({ path: `breaks[${i}].pattern`, msg: 'name a pattern id from patterns, or leave it out' });
  });
  value.patterns.forEach((p, i) => {
    const unknown = p.apps.filter((a) => !names.has(a.toLowerCase()));
    if (unknown.length) problems.push({ path: `patterns[${i}].apps`, msg: `only name apps from the examples: ${apps.join(', ')}` });
  });
  const ids = [...value.patterns.map((p) => p.id), ...value.breaks.map((b) => b.id)];
  if (new Set(ids).size !== ids.length) problems.push({ path: 'patterns', msg: 'give every pattern and break its own id' });
  return problems;
}

/**
 * board.json from the run's findings, in PL-197's shape: the person's screens in the one "yours" group, one group per
 * app with its screens and a sticky on what it does differently, pattern stickies between the groups with arrows to the
 * apps that show them, and a "breaks convention" sticky per break with an arrow to each of the person's screens it is about.
 *
 * @param {{ about: string, yours: { id: string, title: string, image: string }[],
 *   apps: { id: string, name: string, source: { name: string, url: string }, different?: string,
 *     screens: { id: string, title: string, image: string|null, source: { name: string, url: string } }[] }[],
 *   patterns: { id: string, name: string, text: string, apps: string[] }[],
 *   breaks: { id: string, text: string, screens: string[], pattern?: string }[], updated: string }} input
 */
export function boardOf({ about, yours, apps, patterns, breaks, updated }) {
  const groups = [{ id: 'yours', kind: 'yours', title: 'Yours', note: `Your ${about} today` }];
  const cards = [];
  const arrows = [];
  const taken = new Set(['yours']);
  const fresh = (base) => {
    let id = slugOf(base);
    for (let n = 2; taken.has(id); n++) id = `${slugOf(base).slice(0, 36)}-${n}`;
    taken.add(id);
    return id;
  };
  const screenCard = new Map();
  for (const s of yours) {
    const id = fresh(`yours-${s.id}`);
    screenCard.set(s.id, id);
    cards.push({ id, kind: 'image', group: 'yours', image: s.image, title: s.title, app: 'Yours', source: { name: 'Your app', url: '' } });
  }
  const appGroup = new Map();
  for (const app of apps) {
    const gid = fresh(`app-${app.name}`);
    appGroup.set(app.name.toLowerCase(), gid);
    groups.push({ id: gid, kind: 'app', title: app.name, source: app.source, note: '' });
    for (const s of app.screens) {
      cards.push({ id: fresh(`${gid}-${s.id}`), kind: 'image', group: gid, image: s.image, title: s.title, app: app.name, source: s.source });
    }
    if (app.different) cards.push({ id: fresh(`${gid}-different`), kind: 'sticky', group: gid, label: 'Different', text: app.different });
  }
  const patternCard = new Map();
  for (const p of patterns) {
    const id = fresh(`pattern-${p.id}`);
    patternCard.set(p.id, id);
    cards.push({ id, kind: 'sticky', group: null, label: 'Pattern', text: `${p.name}: ${p.text}` });
    for (const name of p.apps) {
      const gid = appGroup.get(name.toLowerCase());
      if (gid) arrows.push({ id: fresh(`${id}-to-${gid}`), from: id, to: gid, label: 'shows it' });
    }
  }
  for (const b of breaks) {
    const id = fresh(`break-${b.id}`);
    cards.push({ id, kind: 'sticky', group: null, label: 'Breaks convention', text: b.text });
    for (const screen of b.screens) {
      const target = screenCard.get(screen);
      if (target) arrows.push({ id: fresh(`${id}-to-${target}`), from: id, to: { card: target, side: 'auto' }, label: '' });
    }
    const pattern = b.pattern && patternCard.get(b.pattern);
    if (pattern) arrows.push({ id: fresh(`${id}-from-${pattern}`), from: pattern, to: id, label: 'convention' });
  }
  return { title: `Refactor ${about}`, about, updated, groups, cards, arrows };
}
