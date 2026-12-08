// The brief can choose workers independently for outside research and read-only source exploration.
export const DISCOVERY_STAGES = ['ground', 'research'];
export const MAX_DISCOVERY_WORKERS = 4;

const READ_UNAVAILABLE = new Set(['cursor', 'muse', 'opencode', 'pi']);
export const canReadCode = (provider) => !READ_UNAVAILABLE.has(provider);
export const canBrowse = (provider) => provider === 'claude' || provider === 'codex';
/** Whether Playout can connect an MCP server to this provider's web research for one run (PL-200). */
export const connectsMcp = (provider) => provider === 'claude';

export function webReference(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

const ROUTE_KEYS = ['provider', 'model', 'effort'];
const plain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function validAgentChoice(value) {
  return plain(value) && typeof value.provider === 'string' && Boolean(value.provider.trim()) && value.provider.length <= 60
    && ['model', 'effort'].every((key) => value[key] === undefined || (typeof value[key] === 'string' && value[key].length <= 120));
}

export function agentRoute(base, choice) {
  if (!choice?.provider) return base;
  const route = { ...base };
  for (const key of ROUTE_KEYS) {
    if (choice[key]) route[key] = choice[key];
    else delete route[key];
  }
  return route;
}

export function discoveryProblem(value, canExplore) {
  if (value === undefined) return null;
  if (!plain(value) || Object.keys(value).some((key) => !DISCOVERY_STAGES.includes(key))) return 'Discovery takes separate research and code exploration crews.';
  if (!canExplore && value.ground !== undefined) return 'Code exploration needs a code folder.';
  for (const stage of DISCOVERY_STAGES) {
    const crew = value[stage];
    if (crew === undefined) continue;
    if (!Array.isArray(crew) || crew.length < 1 || crew.length > MAX_DISCOVERY_WORKERS) {
      return `Choose between one and ${MAX_DISCOVERY_WORKERS} ${stage === 'ground' ? 'code explorers' : 'researchers'}.`;
    }
    if (!crew.every((worker) => worker === null || validAgentChoice(worker))) return 'Choose a provider for each custom worker.';
    if (stage === 'ground' && crew.some((worker) => worker && !canReadCode(worker.provider))) return 'Choose providers with read access for code exploration.';
  }
  return null;
}

/** Merge one stage's override with the project default. Claude's model aliases only run on Claude. */
export function stageRoute(routing, stage) {
  const own = routing?.[stage];
  const route = { ...routing?.default, ...own };
  if (!own?.provider && route.provider !== 'claude' && ['haiku', 'sonnet', 'opus'].includes(own?.model)) delete route.model;
  return route;
}

/** Keep just the chosen overrides. A single inherited worker already is the default. */
export function discoveryChoices(value) {
  return Object.fromEntries(DISCOVERY_STAGES.flatMap((stage) => {
    const crew = value?.[stage];
    if (!crew?.length || (crew.length === 1 && crew[0] === null)) return [];
    return [[stage, crew.map((worker) => worker && Object.fromEntries(ROUTE_KEYS.filter((key) => worker[key]).map((key) => [key, worker[key]])))]];
  }));
}

export function discoveryOf(choices, stage, { hasCode = true, stageOverride } = {}) {
  if (!hasCode && stage === 'ground') return stageOverride ? [] : (choices?.research?.slice(0, 1) ?? []);
  if (!hasCode && stage === 'facts' && !stageOverride && choices?.research?.[0]) return choices.research.slice(0, 1);
  return choices?.[stage] ?? [];
}
