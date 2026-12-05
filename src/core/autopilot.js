// Concept autopilot (PL-181): the toolbox, the shapes of the orchestrator's calls, and the check that keeps concepts distinct.
import { STAGES } from './shapes.js';

/**
 * The autopilot toolbox, read from this one place. The default set is the scout's (docs/research/concept-autopilot-tools.md).
 * `web` tools need a route that can browse; `step` says which part of a run uses it. PL-183 adds the toggles on top.
 */
export const AUTOPILOT_TOOLS = [
  { id: 'web-search', name: 'Web search and page reading', step: 'research', web: true, default: true,
    how: 'Search the web for current competitors, their help pages and public discussions (Reddit, forums), and read the pages you cite.' },
  { id: 'app-store-reviews', name: 'App Store search and customer reviews', step: 'research', web: true, default: true,
    how: 'For iOS, find each named app with https://itunes.apple.com/search?entity=software&term=<name> and read recent reviews from https://itunes.apple.com/us/rss/customerreviews/id=<app id>/sortBy=mostRecent/json.' },
  { id: 'research-workflow', name: 'Playout research and assumptions', step: 'research', default: true,
    how: 'Keep every claim traceable to a source, and record what you assumed instead of asking.' },
  { id: 'frontend-design', name: 'Frontend design guidance', step: 'draw', default: true,
    how: 'Give each screen an intentional, specific look from the direction: real type hierarchy, spacing rhythm and color, no generic template look.' },
  { id: 'playwright', name: 'Playwright prototype check', step: 'prototype', default: true,
    how: 'Click through the working prototype and check what it shows.' },
];

/** The steps a PL-181 run has; a tool for a later step (the working prototype) waits for that step. */
const RUN_STEPS = ['research', 'draw'];

/** The tools one run uses: the defaults for its steps, and the web tools only when its research route can browse. */
export const runTools = ({ web }) => AUTOPILOT_TOOLS.filter((tool) => tool.default && RUN_STEPS.includes(tool.step) && (web || !tool.web));

export const MAX_CONCEPTS = 3;

const Tokens = STAGES.visual.options[0].tokens;

export const AUTOPILOT_SHAPES = {
  // The research worker: research.md, and the questions it would have asked the person.
  scout: { markdown: 'string', sources: [{ title: 'string', 'ref?': 'string' }], questions: ['string'] },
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

/**
 * What a drawing reply gets wrong: a screen missing, a screen with nothing to point at, a screen without its
 * `## <title>` section in the spec, or an element without its `### <data-el id>` entry there (the format PL-182 reads).
 */
export function drawProblems(value, screens) {
  const problems = [];
  const report = (path, msg) => problems.push({ path, msg });
  for (const { id } of screens) if (!value.screens.some((s) => s.id === id)) report('screens', `draw the screen "${id}"`);
  const sections = value.spec.split(/^## /m).slice(1).map((part) => {
    const [title, ...rest] = part.split('\n');
    return { title: title.trim(), entries: new Set([...rest.join('\n').matchAll(/^### +`?([^`\s]+)`?\s*$/gm)].map((m) => m[1])) };
  });
  value.screens.forEach((screen, i) => {
    const ids = elementIds(screen.html);
    if (!ids.length) report(`screens[${i}].html`, 'mark every element a person could point at with data-el="<element-id>"');
    const title = screens.find((s) => s.id === screen.id)?.title;
    const section = sections.find((s) => s.title === title);
    if (title && !section) return report('spec', `add a "## ${title}" section for the screen "${screen.id}"`);
    const missing = ids.filter((id) => !section?.entries.has(id));
    if (missing.length) report('spec', `add a "### <id>" entry under "## ${title}" for: ${missing.join(', ')}`);
  });
  return problems;
}

/** A folder-safe id for a concept name. */
export const conceptSlug = (name, n) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || `concept-${n}`;
