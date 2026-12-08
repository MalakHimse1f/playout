// Concept autopilot (PL-181): the toolbox, the shapes of the orchestrator's calls, and the check that keeps concepts distinct.
import { DV } from '../../kits/devices/devices.js';
import { STAGES } from './shapes.js';

/**
 * The autopilot toolbox, read from this one place (docs/research/concept-autopilot-tools.md). `default` is the scout's
 * recommendation; `web` tools need a route that can browse; `ios` ones apply only to a concept that ships to iOS;
 * `needs` says what the person has to bring ('key' or 'account'); `step` says which part of a run uses it. `what` is for
 * the person, `how` for the agent. PL-183 lets the project turn each on or off and add its own (`autopilot` in playout.json).
 */
export const AUTOPILOT_TOOLS = [
  { id: 'web-search', name: 'Web search and page reading', step: 'research', web: true, default: true,
    what: 'Current competitors, help pages and public discussions.',
    how: 'Search the web for current competitors, their help pages and public discussions (Reddit, forums), and read the pages you cite.' },
  { id: 'app-store-reviews', name: 'App Store search and customer reviews', step: 'research', web: true, ios: true, default: true,
    what: 'Recent iOS reviews of each named app.',
    how: 'For iOS, find each named app with https://itunes.apple.com/search?entity=software&term=<name> and read recent reviews from https://itunes.apple.com/us/rss/customerreviews/id=<app id>/sortBy=mostRecent/json.' },
  { id: 'research-workflow', name: 'Playout research and assumptions', step: 'research', default: true,
    what: 'Keeps claims traceable and records what was assumed.',
    how: 'Keep every claim traceable to a source, and record what you assumed instead of asking.' },
  { id: 'google-play', name: 'Google Play listings', step: 'research', web: true, default: false,
    what: 'Android listings and a few review leads.',
    how: 'Open https://play.google.com/store/apps/details?id=<package>&hl=en_US&gl=US for each named app to confirm what it offers and read the reviews shown.' },
  { id: 'hacker-news', name: 'Hacker News search', step: 'research', web: true, default: false,
    what: 'Niche tools and open-source alternatives.',
    how: 'Search https://hn.algolia.com/api/v1/search?query=<words>&tags=story for niche tools and alternatives; check a product\'s homepage before counting it as active.' },
  { id: 'jina-reader', name: 'Jina Reader', step: 'research', web: true, default: false,
    what: 'Readable text from bulky pages. The page address goes to Jina.',
    how: 'When a page is too bulky to read, fetch https://r.jina.ai/<page url> for its text; cite the original page.' },
  { id: 'search-api', name: 'Brave Search, Tavily or Firecrawl', step: 'research', web: true, needs: 'key', default: false,
    what: 'Search and page extraction when plain web search falls short. Tavily is connected to Claude Code runs with its key saved as “Playout Tavily” in the system keychain.',
    how: 'If BRAVE_API_KEY, TAVILY_API_KEY or FIRECRAWL_API_KEY is set where you run, use that service for search or extraction; otherwise skip it and say so.',
    connects: [{ id: 'tavily', name: 'Tavily', credential: 'Playout Tavily', url: 'https://mcp.tavily.com/mcp/' }] },
  { id: 'frontend-design', name: 'Frontend design guidance', step: 'draw', default: true,
    what: 'An intentional visual direction for each concept.',
    how: 'Give each screen an intentional, specific look from the direction: real type hierarchy, spacing rhythm and color, no generic template look.' },
  { id: 'impeccable', name: 'Impeccable design pass', step: 'draw', default: false,
    what: 'A focused polish pass on hierarchy, contrast and craft.',
    how: 'Before you finish a screen, check its hierarchy, alignment, contrast and spacing as a careful product designer would, and fix what falls short.' },
  { id: 'figma', name: 'Figma MCP', step: 'draw', needs: 'account', default: false,
    what: 'Reads an existing Figma design system for reference.',
    how: 'If a Figma MCP server is connected, read the owner\'s design file for reference; otherwise skip it and say so.' },
  { id: 'playwright', name: 'Playwright prototype check', step: 'prototype', default: true,
    what: 'Taps through the demo.',
    how: 'Tap through the demo and check what it shows.' },
];

/** The steps a PL-181 run has; a tool for a later step (the demo) waits for that step. */
const RUN_STEPS = ['research', 'draw'];

/** Whether a concept with these targets ships to iOS: an Apple phone, foldable or tablet. */
export const shipsToIos = (targetIds) => targetIds.some((id) => {
  const target = DV.targets.find((t) => t.id === id);
  return target?.vendor === 'Apple' && target.group !== 'desktop';
});

export const CUSTOM_KINDS = [
  { id: 'skill', name: 'Skill', source: 'Folder path or git URL' },
  { id: 'mcp', name: 'MCP server', source: 'Command, e.g. npx -y @playwright/mcp@0.0.41' },
  { id: 'http', name: 'Web source', source: 'URL, e.g. https://hn.algolia.com/api/v1/search?query={query}' },
];
export const MAX_CUSTOM_TOOLS = 20;

/** What the agent is told to do with a tool the person added. Their text is data in the prompt; Playout runs nothing. */
const customHow = ({ kind, source }) => ({
  skill: `Read the skill at ${source} (its SKILL.md) and follow it where it helps; answer its questions yourself and record them as assumptions.`,
  mcp: `If an MCP server started with \`${source}\` is connected where you run, use its tools; otherwise skip it and say so.`,
  http: `Fetch ${source} (put your search words in place of {query}) and use what it returns as evidence, citing it.`,
})[kind];

/** Whether a tool is on: the project's choice, else its default. A tool the person added starts on. */
export const toolOn = (choices, tool) => choices?.tools?.[tool.id] ?? tool.default ?? true;

/**
 * The tools one run uses: the ones that are on for its steps, the web tools only when its research route can browse,
 * App Store reviews only for a concept that ships to iOS, and the person's own (in every step, while on).
 */
export function runTools({ web, ios = true, choices } = {}) {
  const builtIn = AUTOPILOT_TOOLS.filter((tool) => toolOn(choices, tool) && RUN_STEPS.includes(tool.step) && (web || !tool.web) && (ios || !tool.ios));
  const own = (choices?.custom ?? []).filter((tool) => toolOn(choices, tool))
    .map((tool) => ({ id: tool.id, name: tool.name, step: 'any', custom: tool.kind, how: customHow(tool) }));
  return [...builtIn, ...own];
}

/** The OS credential store names the run's keyed tools read their keys from (PL-200). */
export const credentialsFor = (tools) => [...new Set(tools.flatMap((t) => (t.connects ?? []).map((c) => c.credential)))];

/**
 * PL-200: the run's keyed tools connected to its agent. `keys` maps a credential name to its key, read from the OS
 * credential store; a service with a key becomes an MCP server for the run only, and its tool tells the agent to use
 * it. The key goes into `servers` alone, never into a tool's text.
 */
export function connectTools(tools, keys) {
  const servers = [];
  const connected = tools.map((tool) => {
    const on = (tool.connects ?? []).filter((c) => keys.get(c.credential));
    if (!on.length) return tool;
    servers.push(...on.map((c) => ({ name: c.id, url: c.url, key: keys.get(c.credential) })));
    const names = on.map((c) => `${c.name} (MCP server ${c.id})`).join(' and ');
    return { ...tool, how: `${names} ${on.length > 1 ? 'are' : 'is'} connected for this run: use its tools for search and page extraction where plain web search falls short, and cite the pages they return.` };
  });
  return { tools: connected, servers };
}

/** A tool list for one step's prompt: its own tools and the person's. */
export const toolsFor = (tools, step) => tools.filter((t) => t.step === step || t.step === 'any').map(({ id, name, how }) => ({ id, name, how }));

const CUSTOM_ID = /^custom-[a-z0-9][a-z0-9-]{0,40}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
const GIT_URL = /^(?:https:\/\/[^\s@]+|git@[\w.-]+:[\w./-]+)$/;

/** The id a tool the person adds gets: from its name, kept apart from every id in use. */
export function customId(name, taken = []) {
  const base = `custom-${String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'tool'}`;
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

/** What a visitor sees in place of a tool's path, command or URL that is the owner's own. */
export const MASKED_SOURCE = '(kept on the owner\'s computer)';

/** Why one tool the person adds cannot be saved, or null. Only its shape is checked: nothing is run or fetched. */
export function customToolProblem(tool) {
  if (!tool || typeof tool !== 'object' || Array.isArray(tool)) return 'Each tool you add is { id, kind, name, source }.';
  if (!CUSTOM_KINDS.some((k) => k.id === tool.kind)) return 'Choose Skill, MCP server or Web source.';
  if (typeof tool.name !== 'string' || !tool.name.trim() || tool.name.length > 60 || CONTROL.test(tool.name)) return 'Give it a name of up to 60 characters.';
  if (!CUSTOM_ID.test(tool.id ?? '')) return `"${tool.name}" needs an id such as custom-${customId(tool.name).slice(7)}.`;
  const source = tool.source;
  if (typeof source !== 'string' || !source.trim() || source !== source.trim() || source.length > 500 || CONTROL.test(source)) {
    return `Give "${tool.name}" ${tool.kind === 'skill' ? 'a folder path or git URL' : tool.kind === 'mcp' ? 'the command that starts it' : 'a URL'} on one line, up to 500 characters.`;
  }
  if (source === MASKED_SOURCE) return null; // put back from this Mac's local.json when saved
  if (tool.kind === 'skill' && /^[a-z][a-z0-9+.-]*:\/\//i.test(source) && !GIT_URL.test(source)) return `"${tool.name}": a skill's git URL starts with https://.`;
  if (tool.kind === 'skill' && /^[a-z][a-z0-9+.-]*:\/\//i.test(source) && /\/\/[^/]*@/.test(source)) return `"${tool.name}": keep sign-in details out of the git URL.`;
  if (tool.kind === 'http') {
    let url;
    try { url = new URL(source); } catch { return `"${tool.name}": the web source is a full http or https URL.`; }
    if (!['http:', 'https:'].includes(url.protocol)) return `"${tool.name}": the web source is a full http or https URL.`;
    if (url.username || url.password) return `"${tool.name}": keep sign-in details out of the URL.`;
  }
  return null;
}

/** Why `autopilot` in playout.json cannot be saved, or null: { tools: { <id>: true|false }, custom: [tool] }. */
export function autopilotProblem(value) {
  if (value === undefined) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '"autopilot" must be an object';
  const extra = Object.keys(value).find((key) => !['tools', 'custom'].includes(key));
  if (extra) return `"autopilot.${extra}" is not an autopilot setting; use "tools" and "custom"`;
  const custom = value.custom ?? [];
  if (!Array.isArray(custom) || custom.length > MAX_CUSTOM_TOOLS) return `"autopilot.custom" must be a list of up to ${MAX_CUSTOM_TOOLS} tools`;
  for (const tool of custom) {
    const why = customToolProblem(tool);
    if (why) return why.replace(/[.]$/, '');
  }
  const ids = custom.map((t) => t.id);
  if (new Set(ids).size !== ids.length) return 'each tool in "autopilot.custom" needs its own id';
  const tools = value.tools ?? {};
  if (!tools || typeof tools !== 'object' || Array.isArray(tools)) return '"autopilot.tools" must be an object of tool ids, each true or false';
  // A custom id may name a tool only another Mac has (its path is in that Mac's local.json).
  const known = new Set(AUTOPILOT_TOOLS.map((t) => t.id));
  for (const [id, on] of Object.entries(tools)) {
    if (!known.has(id) && !CUSTOM_ID.test(id)) return `"autopilot.tools" names "${id}", which is not in the toolbox`;
    if (typeof on !== 'boolean') return `"autopilot.tools.${id}" must be true or false`;
  }
  return null;
}

export const MAX_CONCEPTS = 3;
/**
 * PL-208: a concept covers the whole app a person would use, typically 8 to 12 screens; at Moderate and Deep depth
 * fewer than 6 is sent back. Shallow, the shortest journey that shows the idea, keeps 3 to 5 and is not counted.
 */
export const MIN_SCREENS = 6;
export const MAX_SCREENS = 14;
export const screensFor = (depth) => (depth === 'shallow' ? { min: 1, typical: '3 to 5', whole: false } : { min: MIN_SCREENS, typical: '8 to 12', whole: true });
/** How many screens one drawing worker draws after the entry screen (drawn first, alone, as the style reference). */
export const BATCH_SCREENS = 4;

const Tokens = STAGES.visual.options[0].tokens;

export const AUTOPILOT_SHAPES = {
  // The competitors worker: the start of research.md, the competitors it names, and the questions it would have asked.
  // PL-208: research runs as one worker per source; the reviews and community workers bring first-hand complaints
  // per competitor (`complaints`), or say they found none.
  scout: { markdown: 'string', 'competitors?': ['string'], sources: [{ title: 'string', 'ref?': 'string' }], questions: ['string'] },
  complaints: {
    complaints: [{ competitor: 'string', complaint: 'string', source: { title: 'string', 'ref?': 'string' } }],
    missing: [{ competitor: 'string', why: 'string' }],
  },
  // The orchestrator: its answers to those questions, and one to three concepts.
  concepts: {
    assumptions: [{ question: 'string', answer: 'string', why: 'string' }],
    concepts: [{
      name: 'string', pitch: 'string', wedge: 'string',
      direction: { name: 'string', tokens: Tokens },
      screens: [{ id: 'id', title: 'string' }],
    }],
  },
  // One drawing worker: the concept's screens and its spec.
  draw: { screens: [{ id: 'id', html: 'string' }], spec: 'string' },
  // Make a demo (PL-208): the taps that tie the drawn screens into a clickable demo; Playout builds the page.
  demo: {
    start: 'id',
    taps: [{ screen: 'id', el: 'string', 'go?': 'string', 'set?': [{ screen: 'id', el: 'string', text: 'string' }] }],
  },
  // Make a backlog (PL-187): one item per buildable slice of a concept, each naming its screens, elements and scenarios.
  backlog: {
    items: [{
      title: 'string', screens: ['string'], elements: ['string'], behavior: 'string', ui: 'string',
      scenarios: [{ name: 'string', given: ['string'], when: ['string'], then: ['string'] }],
      // PL-528: the item's scope. Optional so an older reply still reads; the guide asks for all four.
      // PL-222: `assumptions` names the lines of `assumed` by their ids (A1, A2, ...).
      'size?': 'string', 'waits_on?': ['string'], 'assumptions?': ['string'], 'not_in?': ['string'],
    }],
    // PL-222: what the brief, the spec or the assumed answers leave out of the whole concept; every item lists it.
    'out_of_scope?': ['string'],
  },
};

const words = (text) => new Set(String(text).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));

/** How much two wedges say the same thing: shared words over all words (0 to 1). */
function overlap(a, b) {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / new Set([...x, ...y]).size;
}

/**
 * Drops near-duplicates before anything is drawn: a concept whose name or direction repeats an earlier one, or whose
 * wedge mostly says the same. Keeps at most three, in the order given.
 * ponytail: word overlap of 0.6 or more is "the same wedge"; an agent judge can replace it if it lets near-twins through.
 */
export function distinctConcepts(concepts) {
  const kept = [];
  for (const concept of concepts) {
    const same = kept.some((k) => k.name.trim().toLowerCase() === concept.name.trim().toLowerCase()
      || k.direction.name.trim().toLowerCase() === concept.direction.name.trim().toLowerCase()
      || overlap(k.wedge, concept.wedge) >= 0.6);
    if (!same) kept.push(concept);
    if (kept.length === MAX_CONCEPTS) break;
  }
  return kept;
}

/** The data-el ids on a screen, in order, each once. */
export const elementIds = (html) => [...new Set([...String(html).matchAll(/data-el\s*=\s*["']([^"']+)["']/g)].map((m) => m[1]))];

const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;

/**
 * Visible text on a screen that sits in no element with a data-el (PL-208): a person can see it, so the spec must be
 * able to name it. Each piece once, in order. Icons (svg), styles, scripts and the head are left out.
 * ponytail: a tag scanner, not an HTML parser; unclosed tags close with their parent, as agents' markup needs.
 */
export function unmarkedText(html) {
  const src = String(html).replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[!?][^>]*>/g, ' ').replace(/<(script|style|head|title|template|svg|noscript)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  const open = []; // { tag, marked }
  const found = [];
  for (const m of src.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+)/g)) {
    if (m[4] !== undefined) {
      const text = m[4].replace(/&nbsp;|&#160;/gi, ' ').replace(/&[a-z]+;|&#\d+;/gi, '·').replace(/\s+/g, ' ').trim();
      if (text && /[\p{L}\p{N}]/u.test(text) && !open.some((o) => o.marked) && !found.includes(text)) found.push(text);
      continue;
    }
    const [, close, tag, attrs] = m;
    if (close) {
      const at = open.map((o) => o.tag).lastIndexOf(tag.toLowerCase());
      if (at >= 0) open.length = at;
    } else if (!VOID.test(tag) && !/\/\s*$/.test(attrs)) {
      open.push({ tag: tag.toLowerCase(), marked: /(?:^|\s)data-el\s*=/.test(attrs) });
    }
  }
  return found;
}

/** Icons a screen leaves unnamed (PL-208): an svg with neither aria-label nor aria-hidden="true", an img without alt. */
export const unnamedIcons = (html) => [...String(html).matchAll(/<(svg|img)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi)]
  .filter(([, tag, attrs]) => (tag.toLowerCase() === 'svg' ? !/\saria-(?:label\s*=|hidden\s*=\s*["']?true)/i.test(attrs) : !/\salt\s*=/i.test(attrs))).length;

/** spec.md's `## <title>` sections: their title, their text, and the `### <id>` entries in them. */
function specSections(spec) {
  return String(spec).split(/^## /m).slice(1).map((part) => {
    const [title, ...rest] = part.split('\n');
    const text = rest.join('\n');
    return { title: title.trim(), text, entries: new Set([...text.matchAll(/^### +`?([^`\s]+)`?\s*$/gm)].map((m) => m[1])) };
  });
}

// A selector whose last part is html or body itself, not a pseudo-element of it (body::before is an element of its own).
const PAGE = /(?:^|[\s>+~])(?:html|body|:root)(?=$|[.#:[])(?![^\s>+~]*:(?::|before\b|after\b|first-line\b|first-letter\b))[^\s>+~]*$/i;
const SIZING = /(?:^|;)\s*(width|height|overflow(?:-x|-y)?)\s*:/gi;

/**
 * The width, height and overflow a screen sets on html or body (PL-203), in a style block or a style attribute. The
 * frame sets the screen's size; a page that fixes its own shows scrollbars in it (guidance/stages/draw.md).
 * ponytail: a text check of rules and style attributes, not a CSS parser; enough for what agents write.
 */
export function pageSizing(html) {
  const found = new Set();
  const css = [...String(html).matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(',').some((sel) => PAGE.test(sel.trim())));
  // PL-210: an unquoted style attribute (style=height:2000px) counts too.
  const inline = [...String(html).matchAll(/<(?:html|body)\b(?:"[^"]*"|'[^']*'|[^'">])*?\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi)].map((m) => m[1] ?? m[2] ?? m[3]);
  for (const decls of [...rules.map((m) => m[2]), ...inline]) for (const m of decls.matchAll(SIZING)) found.add(m[1].toLowerCase());
  return [...found];
}

/**
 * What a drawing reply gets wrong: a screen missing, a screen with nothing to point at, a screen that sets its own
 * size or overflow on html or body, a screen without its `## <title>` section in the spec, or an element without its
 * `### <data-el id>` entry there (the format PL-182 reads). `strict` (autopilot's drawing workers, PL-208) also
 * sends back visible text outside every data-el and icons with no name.
 */
export function drawProblems(value, screens, { strict = false } = {}) {
  const problems = [];
  const report = (path, msg) => problems.push({ path, msg });
  for (const { id } of screens) if (!value.screens.some((s) => s.id === id)) report('screens', `draw the screen "${id}"`);
  const sections = specSections(value.spec);
  value.screens.forEach((screen, i) => {
    if (!screens.some((s) => s.id === screen.id)) return; // a screen it was not asked for is left out when saved
    const ids = elementIds(screen.html);
    if (!ids.length) report(`screens[${i}].html`, 'mark every element a person could point at with data-el="<element-id>"');
    if (strict) {
      const loose = unmarkedText(screen.html);
      if (loose.length) report(`screens[${i}].html`, `put every visible text inside an element with a data-el; these have none: ${loose.slice(0, 6).map((t) => JSON.stringify(t.slice(0, 40))).join(', ')}`);
      const icons = unnamedIcons(screen.html);
      if (icons) report(`screens[${i}].html`, `name ${icons === 1 ? 'the icon' : `all ${icons} icons`}: aria-label="<what it shows>" on each svg (aria-hidden="true" only beside text that says the same), alt on each img`);
    }
    const sizing = pageSizing(screen.html);
    if (sizing.length) report(`screens[${i}].html`, `remove ${sizing.join(', ')} from html and body: the frame sets the screen's size, so never set a width or height on them and let nothing overflow (use min-height: 100vh to pin to the bottom)`);
    const title = screens.find((s) => s.id === screen.id)?.title;
    const section = sections.find((s) => s.title === title);
    if (title && !section) return report('spec', `add a "## ${title}" section for the screen "${screen.id}"`);
    const missing = ids.filter((id) => !section?.entries.has(id));
    if (missing.length) report('spec', `add a "### <id>" entry under "## ${title}" for: ${missing.join(', ')}`);
  });
  return problems;
}

/** The spec of a concept drawn in parts: the first part's preamble, then each screen's `##` section in screen order. */
export function joinSpecs(specs, screens) {
  const preamble = String(specs[0] ?? '').split(/^## /m)[0].trim();
  const sections = specs.flatMap((spec) => String(spec).split(/^## /m).slice(1).map((part) => ({ title: part.split('\n')[0].trim(), text: `## ${part.trim()}` })));
  const ordered = screens.flatMap((s) => sections.filter((x) => x.title === s.title).slice(0, 1).map((x) => x.text));
  return `${[preamble, ...ordered].filter(Boolean).join('\n\n')}\n`;
}

/**
 * How a concept's screens are drawn (PL-208): the entry screen first, alone, so it can be every other worker's style
 * reference; then the rest in parallel, a few screens each (sizes as even as BATCH_SCREENS allows).
 */
export function screenBatches(screens, size = BATCH_SCREENS) {
  const [first, ...rest] = screens;
  if (!first) return [];
  const count = Math.ceil(rest.length / size);
  const batches = [[first]];
  for (let i = 0, at = 0; i < count; i++) {
    const take = Math.ceil((rest.length - at) / (count - i));
    batches.push(rest.slice(at, at + take));
    at += take;
  }
  return batches;
}

/** What the orchestrator's concepts get wrong beyond their shape: how many, and each one's screens for the depth (PL-208). */
export function conceptsProblems(value, depth) {
  const problems = [];
  const { min } = screensFor(depth);
  if (value.concepts.length < 1 || value.concepts.length > MAX_CONCEPTS) problems.push({ path: 'concepts', msg: 'decide one to three concepts' });
  value.concepts.forEach((c, i) => {
    const ids = c.screens.map((s) => s.id);
    if (ids.length < min || ids.length > MAX_SCREENS) {
      problems.push({ path: `concepts[${i}].screens`, msg: `cover the whole app a person would use in ${min} to ${MAX_SCREENS} screens (typically 8 to 12): every screen of its core journeys, first run, detail, add/edit, settings and the empty or error states that matter; this has ${ids.length}` });
    }
    if (new Set(ids).size !== ids.length) problems.push({ path: `concepts[${i}].screens`, msg: 'give each screen its own id' });
  });
  return problems;
}

/**
 * The live line of a research worker for one thing its agent does (PL-208): "Reading App Store reviews for YNAB".
 * `memo` carries what earlier lines learned (an App Store search names the app whose reviews come next). Null when
 * the event says nothing a person would follow.
 */
export function researchLine(text, memo = {}) {
  const [tool, ...rest] = String(text ?? '').trim().split(/\s+/);
  const arg = rest.join(' ');
  if (/^web_?search$/i.test(tool)) return arg ? `Searching for “${arg.slice(0, 60)}”` : 'Searching the web';
  if (!/^(web_?fetch|fetch)$/i.test(tool)) return null;
  let url;
  try { url = new URL(arg); } catch { return 'Reading a page'; }
  const host = url.hostname.replace(/^www\./, '');
  const term = url.searchParams.get('term');
  if (host === 'itunes.apple.com' && term) {
    memo.app = term.replace(/\+/g, ' ');
    return `Finding ${memo.app} on the App Store`;
  }
  const id = /id=?(\d{5,})/.exec(url.pathname + url.search)?.[1];
  if (/customerreviews/i.test(url.pathname)) {
    memo.names ??= {};
    if (id && !memo.names[id] && memo.app) memo.names[id] = memo.app;
    return memo.names[id] ? `Reading App Store reviews for ${memo.names[id]}` : 'Reading App Store reviews';
  }
  if (host === 'apps.apple.com') {
    const slug = /\/app\/([^/]+)\//.exec(url.pathname)?.[1];
    return `Reading the App Store page${slug ? ` for ${decodeURIComponent(slug).replace(/-/g, ' ')}` : ''}`;
  }
  if (/(^|\.)reddit\.com$/.test(host)) {
    const sub = /\/r\/([^/]+)/.exec(url.pathname)?.[1];
    return `Reading Reddit posts${sub ? ` in r/${sub}` : ''}`;
  }
  return `Reading ${host}`;
}

/** Whether a direction's background is dark, so the device's status bar is drawn light on it (PL-208). */
export function darkBackground(tokens) {
  const colors = Array.isArray(tokens?.color) ? tokens.color : [];
  const hex = colors.find((c) => c?.name === 'background')?.value ?? (typeof tokens?.background === 'string' ? tokens.background : null);
  const m = /^#?([\da-f]{6})$/i.exec(String(hex ?? '').trim());
  if (!m) return false;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.18;
}

/**
 * What a demo gets wrong (PL-185): an element of the drawn screens without its data-el in the app, so
 * the spec would lose it; a file it loads from the network, which the sandbox blocks; or a way out of the app (a link
 * anywhere but `#`, a link that opens another window, setting `location` or `window.open`). The sandbox blocks top
 * navigation and popups either way; what it cannot block is the frame following a link to another page inside itself,
 * which is what this check sends back to the agent (a text check of the reply, not a guarantee).
 */
export function appProblems(value, screens) {
  const problems = [];
  const have = new Set(elementIds(value.html));
  const missing = [...new Set(screens.flatMap((s) => elementIds(s.html)))].filter((id) => !have.has(id));
  if (missing.length) problems.push({ path: 'html', msg: `keep data-el on every element of the drawn screens; missing: ${missing.join(', ')}` });
  // PL-234: no data-screen is asked for: a prototype written before PL-208 has none, and only the demo's own player
  // (demoHtml) reads it, on the templates Playout builds.
  if (/\b(?:src|href)\s*=\s*["']?(?:https?:)?\/\/|url\(\s*["']?(?:https?:)?\/\/|@import/i.test(value.html)) {
    problems.push({ path: 'html', msg: 'inline everything: the prototype runs offline and loads nothing from the network' });
  }
  if (/\bhref\s*=\s*["']?(?!#|javascript:void)[^\s"'>]/i.test(value.html)
    || /\btarget\s*=\s*["']?_(?:blank|top|parent)/i.test(value.html)
    || /\b(?:window\.|document\.|top\.|parent\.|self\.)?location(?:\.href)?\s*=(?!=)|\blocation\.(?:assign|replace)\s*\(|\bwindow\.open\s*\(/.test(value.html)) {
    problems.push({ path: 'html', msg: 'stay inside the app: links only to #, none to other pages or windows, no location changes, no window.open; move between screens in JavaScript' });
  }
  return problems;
}

/**
 * What a demo's wiring gets wrong (PL-208): a tap on a screen or element the drawings do not have, a tap that goes to
 * no screen, or a drawn screen that no path of taps from the start reaches.
 */
export function demoProblems(value, screens) {
  const problems = [];
  const ids = new Map(screens.map((s) => [s.id, new Set(elementIds(s.html))]));
  if (!ids.has(value.start)) problems.push({ path: 'start', msg: `start on a drawn screen: ${[...ids.keys()].join(', ')}` });
  value.taps.forEach((tap, i) => {
    if (!ids.has(tap.screen)) problems.push({ path: `taps[${i}].screen`, msg: `no drawn screen "${tap.screen}"` });
    else if (!ids.get(tap.screen).has(tap.el)) problems.push({ path: `taps[${i}].el`, msg: `screen "${tap.screen}" has no data-el "${tap.el}"` });
    if (tap.go !== undefined && tap.go !== 'back' && !ids.has(tap.go)) problems.push({ path: `taps[${i}].go`, msg: `go to a drawn screen or "back", not "${tap.go}"` });
    (tap.set ?? []).forEach((s, k) => {
      if (!ids.get(s.screen)?.has(s.el)) problems.push({ path: `taps[${i}].set[${k}]`, msg: `screen "${s.screen}" has no data-el "${s.el}"` });
    });
  });
  const reached = new Set(ids.has(value.start) ? [value.start] : []);
  for (let grew = true; grew;) {
    grew = false;
    for (const tap of value.taps) if (reached.has(tap.screen) && ids.has(tap.go) && !reached.has(tap.go)) { reached.add(tap.go); grew = true; }
  }
  const unreached = [...ids.keys()].filter((id) => !reached.has(id));
  if (ids.has(value.start) && unreached.length) problems.push({ path: 'taps', msg: `make every screen reachable by taps from "${value.start}"; no path reaches: ${unreached.join(', ')}` });
  return problems;
}

const attrText = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** One drawn screen as a template of the demo: its styles and body, the attributes of its html and body kept. */
function screenTemplate({ id, html }) {
  const src = String(html).replace(/<!--[\s\S]*?-->/g, '').replace(/<script\b[\s\S]*?<\/script\s*>/gi, '');
  const head = /<head\b[^>]*>([\s\S]*?)<\/head\s*>/i.exec(src)?.[1] ?? '';
  const styles = [...head.matchAll(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi)].map((m) => m[0]).join('');
  const body = /<body\b([^>]*)>([\s\S]*?)(?:<\/body\s*>|$)/i.exec(src);
  const inner = body ? body[2].replace(/<\/html\s*>\s*$/i, '') : src.replace(/<!doctype[^>]*>|<\/?html\b[^>]*>|<head\b[\s\S]*?<\/head\s*>/gi, '');
  const htmlAttrs = /<html\b([^>]*)>/i.exec(src)?.[1].trim() ?? '';
  return `<template data-screen="${attrText(id)}" data-html="${attrText(htmlAttrs)}" data-body="${attrText(body?.[1].trim() ?? '')}">${styles}${inner}</template>`;
}

// Shows one screen's template at a time in the page's own body; a tap on a wired data-el (the innermost wired one)
// sets its canned texts (the element's first text, so labels inside it stay; a field's value, PL-234) and goes where
// the wiring says; "back" goes to the screen before; forms never submit, and a drawn link off the happy paths does
// nothing (PL-208 review: it would take the frame away from the demo). PL-234: a tap that goes to a screen already in
// the history goes back to it, so back from there goes where that screen was reached from; and the screen shown is on
// the html element as data-po-screen, which the canvas's picker sends with a tap so the spec follows the screen.
const DEMO_PLAYER = `addEventListener('DOMContentLoaded',()=>{const W=JSON.parse(document.getElementById('po-wiring').textContent);const S=new Map();const hist=[];let cur=null;
const put=(el,s)=>{for(const a of [...el.attributes])el.removeAttribute(a.name);const t=document.createElement('template');t.innerHTML='<i '+(s||'')+'></i>';for(const a of t.content.firstChild.attributes)el.setAttribute(a.name,a.value);};
const show=(id,back)=>{const t=document.querySelector('template[data-screen="'+id+'"]');if(!t)return;if(cur&&!back&&cur!==id){const i=hist.indexOf(id);if(i<0)hist.push(cur);else hist.length=i;}cur=id;put(document.documentElement,t.dataset.html);document.documentElement.setAttribute('data-po-screen',id);put(document.body,t.dataset.body);document.body.replaceChildren(t.content.cloneNode(true));
for(const [k,v] of S){const [s,el]=k.split('\\n');if(s===id)for(const e of document.body.querySelectorAll('[data-el]'))if(e.dataset.el===el)txt(e,v);}scrollTo(0,0);};
const txt=(e,v)=>{if(e.matches('input,textarea')){e.value=v;return;}const w=document.createTreeWalker(e,4);let n;while((n=w.nextNode())&&!n.nodeValue.trim());if(n)n.nodeValue=v;else e.textContent=v;};
document.addEventListener('click',(e)=>{for(let t=e.target.closest('[data-el]');t;t=t.parentElement&&t.parentElement.closest('[data-el]')){const w=W.taps.find((x)=>x.screen===cur&&x.el===t.dataset.el);if(!w)continue;e.preventDefault();for(const s of w.set||[])S.set(s.screen+'\\n'+s.el,s.text);if(w.go==='back'){const p=hist.pop();if(p)show(p,true);}else show(w.go||cur,!w.go);return;}if(e.target.closest('a[href]'))e.preventDefault();});
document.addEventListener('submit',(e)=>e.preventDefault());show(W.start);});`;

/**
 * The clickable demo (PL-208, Lane: "a functional mock that the user can press buttons and go through the happy
 * paths"): the drawn screens themselves, one shown at a time, tied together by the agent's wiring. Playout builds it,
 * so the agent writes only the taps and it takes a minute or two, not the whole app.
 */
export function demoHtml(screens, wiring, title = 'Demo') {
  const data = JSON.stringify({ start: wiring.start, taps: wiring.taps }).replace(/</g, '\\u003c');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${attrText(title).replace(/</g, '&lt;')}</title>`
    + `${screens.map(screenTemplate).join('\n')}<script type="application/json" id="po-wiring">${data}</script><script>${DEMO_PLAYER}</script></head><body></body></html>`;
}

/** A folder-safe id for a concept name. */
export const conceptSlug = (name, n) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || `concept-${n}`;

/** Visual design (PL-183): Claude Opus or Gemini Neon at high effort or higher are recommended; nothing is blocked. */
export const RECOMMENDED_VISUAL = { provider: 'claude', model: 'opus', effort: 'high' };

/**
 * The route visual design runs on (PL-208): the project's own `routing.visual` when it names a provider or model,
 * else the recommended Claude Opus at high effort when Claude Code is available here, else every stage's default.
 */
export function visualRoute(routing, providers) {
  const own = routing?.visual;
  if (own?.provider || own?.model) return { ...routing?.default, ...own };
  const claude = (providers ?? []).find((p) => p.id === RECOMMENDED_VISUAL.provider);
  if (claude?.available && (claude.models ?? []).includes(RECOMMENDED_VISUAL.model)) return { ...routing?.default, ...own, ...RECOMMENDED_VISUAL };
  return { ...routing?.default, ...own };
}
export const VISUAL_NOTE = 'GPT models are weaker at visual design. Recommended: Claude Opus (high or higher) or Gemini Neon (high or higher).';
export const recommendedForVisual = (slug) => /opus|neon/i.test(String(slug ?? ''));
/** Whether a route runs visual design on a GPT model (Codex's own default is one). */
export const weakAtVisual = (route) => (route?.model ? /gpt/i.test(route.model) : route?.provider === 'codex');
