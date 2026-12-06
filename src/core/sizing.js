// Pure sizing v1 core (SPEC.md section 19). Runs in both the server and the browser (no Node APIs).
// Estimates one agent's time and token range from builds, scenarios, screens, and layout configurations,
// calibrates from the last 20 comparable finished work orders (seed numbers until 5), and tracks range hit rate.

export const SIZING_METHOD = 'agent-time-v1';
export const AGENT_TIME_UNIT = 'agent-time';
export const BASELINE_CONFIGS = 3;
export const CALIBRATION_MIN = 5;
export const CALIBRATION_WINDOW = 20;
export const SCREENSHOT_SECONDS = 5;

/** Planning stages (ground through plan): measured across nine unattended attempts. */
export const PLANNING_SEED = Object.freeze({
  minutes: 8,
  tokens: 300_000,
  measured: true,
});

/**
 * Single work order seed numbers from 50 successful single-order build runs across 9 attempts.
 * Ranges are the middle 60% (20th to 80th percentile).
 */
export const ORDER_SEEDS = Object.freeze({
  sonnet: Object.freeze({
    minutes: Object.freeze({ n: 3.4, lo: 2.3, hi: 6.4 }),
    tokens: Object.freeze({ n: 500_000, lo: 340_000, hi: 940_000 }),
    measured: true,
  }),
  haiku: Object.freeze({
    minutes: Object.freeze({ n: 3.4, lo: 2.5, hi: 4.3 }),
    tokens: Object.freeze({ n: 800_000, lo: 590_000, hi: 1_010_000 }),
    measured: true,
  }),
  default: Object.freeze({
    minutes: Object.freeze({ n: 3.4, lo: 2.3, hi: 6.4 }),
    tokens: Object.freeze({ n: 650_000, lo: 500_000, hi: 800_000 }),
    measured: true,
  }),
});

/** Extra layout cost beyond the 3 measured configurations: assumed, never measured. */
export const EXTRA_LAYOUT_SEED = Object.freeze({
  minutes: Object.freeze({ n: 0.5, lo: 0, hi: 1.0 }),
  tokens: Object.freeze({ n: 100_000, lo: 0, hi: 200_000 }),
  measured: false,
  assumed: true,
});

/** Small, normal, and large option weights from the spread of measured runs (label accuracy not yet shown). */
export const OPTION_WEIGHTS = Object.freeze({
  small: 0.7,
  normal: 1,
  large: 1.6,
});

export const OPTION_SIZES = Object.freeze(['small', 'normal', 'large']);

/** Plain-language summary of what v1 measures versus what it still assumes. */
export const SIZING_NOTES = Object.freeze({
  measured: Object.freeze([
    'One work order median: 3.4 min (Sonnet 2.3 to 6.4 min, about 0.5M tokens; Haiku 2.5 to 4.3 min, about 0.8M tokens across 50 runs).',
    'Planning stages: about 8 min and 0.3M tokens.',
    'Screenshots: about 5 seconds each (screens times layout configurations).',
  ]),
  assumed: Object.freeze([
    'Each extra layout beyond 3 configurations adds 0.5 min (range 0 to 1 min) and 0.1M tokens (range 0 to 0.2M). Not yet measured.',
    'A second build costs as much as the first apart from planning. Not yet measured.',
    'Small, normal, and large option labels (0.7, 1, and 1.6 of a normal order) reflect run spread, not yet proven to pick the right runs.',
  ]),
  notCounted: Object.freeze([
    'Your own time deciding and reviewing.',
    'Rework after a rejection.',
    'Waiting for a usage limit to reset.',
  ]),
});

/**
 * Codebases whose behavior is written separately.
 * SwiftUI iPhone, iPad, and iPhone Duo share one build; Android and Web are separate builds.
 */
export const BUILD_GROUPS = Object.freeze([
  Object.freeze({ id: 'swiftui', name: 'SwiftUI', targets: Object.freeze(['iphone', 'ipad', 'duo']) }),
  Object.freeze({ id: 'android', name: 'Android', targets: Object.freeze(['android-fold']) }),
  Object.freeze({ id: 'web', name: 'Web', targets: Object.freeze(['web']) }),
  Object.freeze({ id: 'macos', name: 'macOS', targets: Object.freeze(['mac']) }),
  Object.freeze({ id: 'windows', name: 'Windows', targets: Object.freeze(['windows']) }),
]);

/** The six layout configurations of iPhone Duo (closed portrait/landscape, open landscape/portrait, book, tabletop). */
export const DUO_SIX_CONFIGS = Object.freeze([
  'closed',
  'closed-landscape',
  'open-landscape',
  'open-portrait',
  'book',
  'seated',
]);

const round = (n) => Math.round(n * 100) / 100;
const roundInt = (n) => Math.round(n);

/** True when a project or unit sizes by one agent's time instead of engineer days or points. */
export function isAgentTime(unitOrSettings) {
  const unit = typeof unitOrSettings === 'string' ? unitOrSettings : unitOrSettings?.unit;
  return unit === AGENT_TIME_UNIT;
}

/** Normalizes a model identifier (e.g. "claude-haiku-4-5" or "sonnet") to a calibration/seed key. */
export function modelFamily(model) {
  const raw = String(model ?? '').trim().toLowerCase();
  if (!raw) return 'default';
  if (raw.includes('haiku')) return 'haiku';
  if (raw.includes('sonnet')) return 'sonnet';
  if (raw.includes('opus')) return 'opus';
  return raw;
}

/** Seed rates for a model family. */
export function seedForModel(model) {
  const key = modelFamily(model);
  return ORDER_SEEDS[key] ?? ORDER_SEEDS.default;
}

/** The build group a target belongs to (SwiftUI groups iphone, ipad, and duo together). */
export function buildOfTarget(targetId) {
  const id = String(targetId ?? '').trim().toLowerCase();
  const group = BUILD_GROUPS.find((g) => g.targets.includes(id));
  if (group) return { id: group.id, name: group.name };
  if (id.startsWith('android')) return { id: 'android', name: 'Android' };
  if (id.startsWith('ios') || id.startsWith('ipad')) return { id: 'swiftui', name: 'SwiftUI' };
  return { id: id || 'other', name: targetId || 'Other' };
}

/**
 * Counts builds and layout configurations directly from a normalized list of targets `[{ id, states }]`.
 * Returns `{ builds, configurations, byBuild }`.
 */
export function buildsAndConfigurations(targets = []) {
  const normalized = (targets ?? []).map((t) => (
    typeof t === 'string' ? { id: t, states: [] } : { id: t.id, states: Array.isArray(t.states) ? t.states : [] }
  ));
  const groups = new Map();
  let configurations = 0;
  for (const t of normalized) {
    const build = buildOfTarget(t.id);
    if (!groups.has(build.id)) {
      groups.set(build.id, { id: build.id, name: build.name, targets: [], configurations: 0 });
    }
    const entry = groups.get(build.id);
    const count = t.states.length;
    entry.targets.push({ id: t.id, states: [...t.states], configurations: count });
    entry.configurations += count;
    configurations += count;
  }
  const byBuild = [...groups.values()];
  return {
    builds: byBuild.length,
    configurations,
    byBuild,
  };
}

/** Normalizes an option size label ('small' | 'normal' | 'large'), defaulting to 'normal'. */
export function normalizeOptionSize(value) {
  const s = String(value ?? '').trim().toLowerCase();
  if (s === 'small' || s === 's') return 'small';
  if (s === 'large' || s === 'l') return 'large';
  return 'normal';
}

/** Numeric weight of an option or cost object (0.7, 1, or 1.6). */
export function optionWeight(optionOrCost) {
  if (typeof optionOrCost === 'string') return OPTION_WEIGHTS[normalizeOptionSize(optionOrCost)];
  const size = optionOrCost?.cost?.size ?? optionOrCost?.size;
  if (size) return OPTION_WEIGHTS[normalizeOptionSize(size)];
  return OPTION_WEIGHTS.normal;
}

/** Option size label of an option or cost object ('small' | 'normal' | 'large'). */
export function optionSizeLabel(optionOrCost) {
  if (typeof optionOrCost === 'string') return normalizeOptionSize(optionOrCost);
  const size = optionOrCost?.cost?.size ?? optionOrCost?.size;
  return normalizeOptionSize(size);
}

// ---------- statistics and calibration ----------

/** Sorted numeric quantile using linear interpolation (p in [0, 1]). */
export function quantile(values, p) {
  const nums = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!nums.length) return null;
  if (nums.length === 1) return nums[0];
  const idx = (nums.length - 1) * Math.max(0, Math.min(1, p));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return nums[lo];
  return nums[lo] + (nums[hi] - nums[lo]) * (idx - lo);
}

export const median = (values) => quantile(values, 0.5);

/**
 * Classifies a work order as 'layout' or 'behavior'.
 * Explicit `order.work_kind` / `order.workKind` wins; else checks title/goal/screens cues.
 */
export function classifyOrderKind(order) {
  const explicit = String(order?.work_kind ?? order?.workKind ?? '').trim().toLowerCase();
  if (explicit === 'layout' || explicit === 'behavior') return explicit;
  if (order?.kind === 'layout') return 'layout';
  const text = `${order?.title ?? ''} ${order?.goal ?? ''}`.toLowerCase();
  const hasLayoutWords = /\b(layout|layouts|pose|poses|orientation|responsive|adaptive|tabletop|book mode|foldable|configuration|configurations|safe area|split view|portrait|landscape)\b/.test(text);
  const hasBehaviorWords = /\b(model|store|persist|storage|sync|api|auth|logic|rule|validate|calculation|service|data|state|action|save|create|delete|edit|filter|sort|foundation|setup|scaffold)\b/.test(text);
  if (hasLayoutWords && !hasBehaviorWords && !order?.scenario) return 'layout';
  return 'behavior';
}

/**
 * Extracts a normalized token count from a run's usage object.
 * Returns a positive finite number, or null when the harness reported no tokens (never 0).
 */
export function measuredTokens(usage) {
  if (!usage || typeof usage !== 'object') return null;
  const total = Number(usage.total);
  if (Number.isFinite(total) && total > 0) return total;
  const parts = ['input', 'output', 'cache_read', 'cache_write', 'reasoning']
    .map((k) => Number(usage[k]))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (!parts.length) return null;
  const sum = parts.reduce((a, b) => a + b, 0);
  return sum > 0 ? sum : null;
}

/**
 * Selects up to the last `window` (default 20) comparable finished work order samples
 * matching `model`, `build`, and `kind`.
 */
export function comparableOrders(samples = [], { model = 'default', build = null, kind = 'behavior', window = CALIBRATION_WINDOW } = {}) {
  const wantedModel = modelFamily(model);
  const wantedKind = kind === 'layout' ? 'layout' : 'behavior';
  const wantedBuild = build ? String(build).toLowerCase() : null;
  const matched = (samples ?? []).filter((s) => {
    if (!s || s.ok === false) return false;
    if (!Number.isFinite(s.minutes) || s.minutes < 0) return false;
    const sKind = s.kind === 'layout' ? 'layout' : 'behavior';
    if (sKind !== wantedKind) return false;
    if (wantedModel !== 'default' && modelFamily(s.model) !== wantedModel) return false;
    if (wantedBuild && s.build && String(s.build).toLowerCase() !== wantedBuild) return false;
    return true;
  });
  // Sort oldest -> newest by `at` when present so `.slice(-window)` keeps the most recent 20.
  const ordered = matched.every((s) => typeof s.at === 'string')
    ? [...matched].sort((a, b) => a.at.localeCompare(b.at))
    : matched;
  return ordered.slice(-window);
}

/**
 * Calibrates per-order minutes and tokens from the last 20 comparable finished work orders.
 * Uses seed numbers until there are at least 5 comparable orders, and always reports which was used.
 */
export function calibrate(samples = [], { model = 'default', build = null, kind = 'behavior' } = {}) {
  const comparable = comparableOrders(samples, { model, build, kind });
  const seed = kind === 'layout' ? EXTRA_LAYOUT_SEED : seedForModel(model);
  const count = comparable.length;
  const knownTokenValues = comparable
    .map((s) => (Number.isFinite(s.tokens) && s.tokens > 0 ? s.tokens : null))
    .filter((v) => v !== null);
  const unknownTokensCount = count - knownTokenValues.length;

  let minutes = { ...seed.minutes };
  let source = 'seed';
  if (count >= CALIBRATION_MIN) {
    const mins = comparable.map((s) => s.minutes);
    minutes = {
      n: round(median(mins)),
      lo: round(quantile(mins, 0.2)),
      hi: round(quantile(mins, 0.8)),
    };
    source = 'measured';
  }

  let tokens = { ...seed.tokens };
  let tokensSource = 'seed';
  if (knownTokenValues.length >= CALIBRATION_MIN) {
    tokens = {
      n: roundInt(median(knownTokenValues)),
      lo: roundInt(quantile(knownTokenValues, 0.2)),
      hi: roundInt(quantile(knownTokenValues, 0.8)),
    };
    tokensSource = 'measured';
  }

  return {
    source,
    tokensSource,
    sampleCount: count,
    tokenSampleCount: knownTokenValues.length,
    unknownTokensCount,
    needed: CALIBRATION_MIN,
    window: CALIBRATION_WINDOW,
    model: modelFamily(model),
    build: build ?? null,
    kind: kind === 'layout' ? 'layout' : 'behavior',
    minutes,
    tokens,
  };
}

/**
 * Computes how often actual measurements landed inside their estimated [lo, hi] range.
 * Each item is `{ estimated: { lo, hi }, actual }` (items with null/non-finite actuals are ignored).
 */
export function hitRate(comparisons = []) {
  const valid = (comparisons ?? []).filter(
    (c) => Number.isFinite(c?.actual) && Number.isFinite(c?.estimated?.lo) && Number.isFinite(c?.estimated?.hi),
  );
  if (!valid.length) return { total: 0, hits: 0, rate: null };
  const hits = valid.filter((c) => c.actual >= c.estimated.lo && c.actual <= c.estimated.hi).length;
  return {
    total: valid.length,
    hits,
    rate: Math.round((hits / valid.length) * 100),
  };
}

// ---------- slice and option estimates ----------

/**
 * Estimates one agent's minutes and tokens for a slice (SPEC.md section 19).
 *
 * Minutes = 8 + builds * ((weightedScenarios + 1) * orderMin + extraLayouts * extraLayoutMin) + screenshots * 5s
 * Tokens  = 0.3M + builds * ((weightedScenarios + 1) * orderTokens + extraLayouts * extraLayoutTokens)
 *
 * When `targets` (or `byBuild`) is supplied, builds and configurations come from the targets and extra layouts
 * are counted per build beyond 3 configurations. When raw `{ builds, configurations }` are supplied without
 * `targets`, the formula applies directly to those counts.
 */
export function estimateSlice({
  scenarios = 0,
  scenarioWeights = null,
  screens = 0,
  targets = null,
  builds = null,
  configurations = null,
  byBuild = null,
  model = 'default',
  calibrationSamples = [],
  planning = PLANNING_SEED,
  extraOrderMinutes = 0,
} = {}) {
  const fromTargets = targets ? buildsAndConfigurations(targets) : null;
  const resolvedByBuild = byBuild ?? fromTargets?.byBuild ?? null;
  const buildCount = Math.max(1, builds ?? fromTargets?.builds ?? 1);
  const configCount = Math.max(0, configurations ?? fromTargets?.configurations ?? BASELINE_CONFIGS);
  const screenCount = Math.max(0, Number(screens) || 0);
  const scenarioCount = Math.max(0, Number(scenarios) || 0);
  const weightedScenarios = Array.isArray(scenarioWeights)
    ? round(scenarioWeights.reduce((acc, w) => acc + (Number.isFinite(w) ? w : 1), 0))
    : scenarioCount;
  const orderCount = scenarioCount > 0 ? round(weightedScenarios + 1) : 0;

  const primaryBuild = resolvedByBuild?.[0]?.id ?? null;
  const behaviorCal = calibrate(calibrationSamples, { model, build: primaryBuild, kind: 'behavior' });
  const layoutCal = calibrate(calibrationSamples, { model, build: primaryBuild, kind: 'layout' });

  // Extra layouts beyond 3 configurations per build (since measured order time already held 3).
  let totalExtraLayouts = 0;
  let buildMin = { n: 0, lo: 0, hi: 0 };
  let buildTok = { n: 0, lo: 0, hi: 0 };

  if (resolvedByBuild && resolvedByBuild.length) {
    for (const grp of resolvedByBuild) {
      const cal = calibrate(calibrationSamples, { model, build: grp.id, kind: 'behavior' });
      const lCal = calibrate(calibrationSamples, { model, build: grp.id, kind: 'layout' });
      const extraCfg = Math.max(0, grp.configurations - BASELINE_CONFIGS);
      const extraLayouts = screenCount * extraCfg;
      totalExtraLayouts += extraLayouts;
      for (const k of ['n', 'lo', 'hi']) {
        buildMin[k] += orderCount * cal.minutes[k] + extraLayouts * lCal.minutes[k];
        buildTok[k] += orderCount * cal.tokens[k] + extraLayouts * lCal.tokens[k];
      }
    }
  } else {
    const extraCfg = Math.max(0, configCount - BASELINE_CONFIGS);
    const extraPerBuild = screenCount * extraCfg;
    totalExtraLayouts = buildCount * extraPerBuild;
    for (const k of ['n', 'lo', 'hi']) {
      buildMin[k] = buildCount * (orderCount * behaviorCal.minutes[k] + extraPerBuild * layoutCal.minutes[k]);
      buildTok[k] = buildCount * (orderCount * behaviorCal.tokens[k] + extraPerBuild * layoutCal.tokens[k]);
    }
  }

  const screenshots = screenCount * configCount;
  const screenshotMin = (screenshots * SCREENSHOT_SECONDS) / 60;
  const planMin = scenarioCount > 0 || screenCount > 0 ? planning.minutes : 0;
  const planTok = scenarioCount > 0 || screenCount > 0 ? planning.tokens : 0;
  const overrideDelta = Number.isFinite(extraOrderMinutes) ? extraOrderMinutes : 0;

  const minutes = {
    n: Math.max(0, round(planMin + buildMin.n + screenshotMin + overrideDelta)),
    lo: Math.max(0, round(planMin + buildMin.lo + screenshotMin + overrideDelta)),
    hi: Math.max(0, round(planMin + buildMin.hi + screenshotMin + overrideDelta)),
  };
  const tokens = {
    n: Math.max(0, roundInt(planTok + buildTok.n)),
    lo: Math.max(0, roundInt(planTok + buildTok.lo)),
    hi: Math.max(0, roundInt(planTok + buildTok.hi)),
  };

  return {
    method: SIZING_METHOD,
    model: modelFamily(model),
    source: behaviorCal.source,
    tokensSource: behaviorCal.tokensSource,
    layoutSource: layoutCal.source,
    sampleCount: behaviorCal.sampleCount,
    calibration: {
      behavior: behaviorCal,
      layout: layoutCal,
    },
    counts: {
      scenarios: scenarioCount,
      weightedScenarios,
      orders: orderCount,
      screens: screenCount,
      configurations: configCount,
      builds: buildCount,
      extraLayouts: totalExtraLayouts,
      screenshots,
    },
    breakdown: {
      planningMin: round(planMin),
      planningTokens: planTok,
      ordersMin: round(buildMin.n - totalExtraLayouts * layoutCal.minutes.n),
      extraLayoutsMin: round(totalExtraLayouts * layoutCal.minutes.n),
      screenshotMin: round(screenshotMin),
    },
    minutes,
    tokens,
    assumptions: [
      ...(totalExtraLayouts > 0 && layoutCal.source === 'seed' ? ['Extra layouts use the assumed 0.5 min (0 to 1 min) and 0.1M tokens rate.'] : []),
      ...(buildCount > 1 ? ['Additional builds are assumed to cost the same as the first apart from planning.'] : []),
    ],
  };
}

/**
 * Estimates one option's share of agent time and tokens across the feature's builds.
 * If an engineer overrode the minutes (`overrideMinutes`), that figure replaces the formula weight.
 */
export function estimateOption({
  size = 'normal',
  builds = 1,
  model = 'default',
  calibrationSamples = [],
  buildId = null,
  overrideMinutes = null,
} = {}) {
  const label = normalizeOptionSize(size);
  const weight = OPTION_WEIGHTS[label];
  const cal = calibrate(calibrationSamples, { model, build: buildId, kind: 'behavior' });
  const b = Math.max(1, Number(builds) || 1);
  if (Number.isFinite(overrideMinutes)) {
    const ratio = cal.minutes.n > 0 ? overrideMinutes / (b * cal.minutes.n) : weight;
    return {
      size: label,
      weight,
      overridden: true,
      source: 'override',
      minutes: { n: round(overrideMinutes), lo: round(overrideMinutes), hi: round(overrideMinutes) },
      tokens: {
        n: roundInt(b * ratio * cal.tokens.n),
        lo: roundInt(b * ratio * cal.tokens.lo),
        hi: roundInt(b * ratio * cal.tokens.hi),
      },
    };
  }
  return {
    size: label,
    weight,
    overridden: false,
    source: cal.source,
    minutes: {
      n: round(b * weight * cal.minutes.n),
      lo: round(b * weight * cal.minutes.lo),
      hi: round(b * weight * cal.minutes.hi),
    },
    tokens: {
      n: roundInt(b * weight * cal.tokens.n),
      lo: roundInt(b * weight * cal.tokens.lo),
      hi: roundInt(b * weight * cal.tokens.hi),
    },
  };
}

// ---------- formatting (plain short English, American spelling, no em dashes) ----------

/** Formats minutes into plain agent time, e.g. "about 56 min", "about 1h 34m", "3.4 min". */
export function formatMinutes(n, { about = false, exact = false } = {}) {
  if (!Number.isFinite(n)) return 'unknown';
  const prefix = about ? 'about ' : '';
  if (n === 0) return `${prefix}0 min`;
  if (n > 0 && n < 1 && !exact) return `${prefix}under 1 min`;
  if (n < 60) {
    const val = exact || n < 10 ? Math.round(n * 10) / 10 : Math.round(n);
    return `${prefix}${val} min`;
  }
  const totalMin = Math.round(n);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins === 0 ? `${prefix}${hours}h` : `${prefix}${hours}h ${mins}m`;
}

/** Formats a minute range like "45 to 68 min" or "50 min to 2h 17m". */
export function formatMinutesRange(range) {
  if (!range || !Number.isFinite(range.lo) || !Number.isFinite(range.hi)) return '';
  if (Math.round(range.lo) === Math.round(range.hi)) return formatMinutes(range.n ?? range.lo);
  if (range.lo < 60 && range.hi < 60) {
    const lo = range.lo < 10 ? Math.round(range.lo * 10) / 10 : Math.round(range.lo);
    const hi = range.hi < 10 ? Math.round(range.hi * 10) / 10 : Math.round(range.hi);
    return `${lo} to ${hi} min`;
  }
  return `${formatMinutes(range.lo)} to ${formatMinutes(range.hi)}`;
}

/** Formats a single token count cleanly ("0.5M", "800k", "unknown"). Never shows 0 for unknown. */
export function formatTokens(n) {
  if (!Number.isFinite(n) || n <= 0) return 'unknown';
  if (n >= 1_000_000) {
    const m = Math.round((n / 1_000_000) * 10) / 10;
    return `${m}M`;
  }
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(Math.round(n));
}

/** Formats a token range like "6.8M to 11.2M tokens". */
export function formatTokenRange(tokens) {
  if (!tokens || !Number.isFinite(tokens.lo) || !Number.isFinite(tokens.hi)) return 'tokens unknown';
  if (tokens.lo <= 0 && tokens.hi <= 0) return 'tokens unknown';
  const lo = formatTokens(tokens.lo);
  const hi = formatTokens(tokens.hi);
  if (lo === hi) return `${lo} tokens`;
  return `${lo} to ${hi} tokens`;
}

/** Capitalized label for an option size ('Small', 'Normal', 'Large'). */
export function formatOptionSize(size) {
  const s = normalizeOptionSize(size);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------- estimate against actual (server/sizing.js, backlog/signoff.js) ----------

/** Extracts normalized finished work order samples from one feature record. */
export function recordOrderSamples(record, fallbackBuild = null) {
  const fromLog = Array.isArray(record?.sizingRuns) ? record.sizingRuns : [];
  const seen = new Set();
  const list = [];
  const push = (item) => {
    if (!item || !Number.isFinite(item.minutes)) return;
    const key = `${item.orderId ?? ''}|${item.at ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    list.push({
      featureId: record.id,
      featureTitle: record.title,
      orderId: item.orderId ?? null,
      at: item.at ?? record.updated ?? '',
      method: item.method ?? SIZING_METHOD,
      kind: item.kind === 'layout' ? 'layout' : 'behavior',
      build: item.build ?? fallbackBuild,
      model: item.model ?? null,
      provider: item.provider ?? null,
      minutes: item.minutes,
      tokens: item.tokens === 'unknown' || !Number.isFinite(item.tokens) || item.tokens <= 0 ? null : item.tokens,
      tokensUnknown: item.tokens === 'unknown' || !Number.isFinite(item.tokens) || item.tokens <= 0,
      ...(typeof item.cost_usd === 'number' ? { cost_usd: item.cost_usd } : {}),
      ok: true,
    });
  };
  for (const item of fromLog) push(item);
  for (const [orderId, entry] of Object.entries(record?.orders ?? {})) {
    if (entry?.state === 'done' && entry.actual) push({ orderId, ...entry.actual });
  }
  return list;
}

/**
 * When the current slice's round started, in ms: 0 for slice 1, or when the round kept no start time (record.pastSlices).
 * Something dated at or after it belongs to the current slice, as core/record.js sliceAt tells.
 */
export const roundStart = (record) => Date.parse(record?.pastSlices?.at(-1)?.started?.at ?? '') || 0;

/** Whether something dated `at` belongs to the current slice. */
export const inSlice = (record, at) => {
  const since = roundStart(record);
  return !since || Date.parse(at ?? '') >= since;
};

/**
 * The current slice's agent runs: earlier slices' stay on the record but are not this slice's. Everything that totals
 * runs, tokens, time or cost for "this slice" reads these (Backlog's Measured so far, fix rounds' allowance, Outcomes).
 */
export const sliceRuns = (record) => (Array.isArray(record?.runs) ? record.runs : []).filter((r) => inSlice(record, r?.at));

/** Compares a slice's frozen hand-off estimate against its recorded run/order actuals, if any. Pure: also read by the web app. */
export function featureComparison(record) {
  const frozen = record?.handoff?.snapshot?.sizing ?? null;
  if (!frozen) return null;
  const planOrders = record?.stage?.plan?.orders ?? [];
  const totalOrders = planOrders.length;
  const doneOrders = planOrders.filter((o) => record?.orders?.[o.id]?.state === 'done').length;
  // A later slice counts only the work orders and runs since its round started.
  const orderSamples = recordOrderSamples(record).filter((s) => inSlice(record, s.at));
  const runs = sliceRuns(record);
  const buildRuns = runs.filter((r) => r.stage === 'build' || r.stage === 'fix');
  const planRuns = runs.filter((r) => ['ground', 'research', 'facts', 'decisions', 'layout', 'plan'].includes(r.stage));

  const hasBuildData = orderSamples.length > 0 || buildRuns.length > 0;
  if (!hasBuildData) {
    return {
      featureId: record.id,
      title: record.title,
      handedOffAt: record.handoff.at ?? frozen.capturedAt ?? null,
      method: frozen.method ?? SIZING_METHOD,
      source: frozen.source ?? 'seed',
      model: frozen.model ?? null,
      counts: frozen.counts ?? null,
      estimatedMinutes: frozen.minutes ?? null,
      estimatedTokens: frozen.tokens ?? null,
      actualMinutes: null,
      actualTokens: null,
      tokensUnknown: false,
      costUsd: null,
      completedOrders: doneOrders,
      totalOrders,
      complete: false,
      inMinutesRange: null,
      inTokensRange: null,
    };
  }

  const orderMinutes = orderSamples.length
    ? orderSamples.reduce((acc, s) => acc + s.minutes, 0)
    : buildRuns.reduce((acc, r) => acc + ((r.ms ?? 0) / 60_000), 0);
  const planningMinutes = planRuns.reduce((acc, r) => acc + ((r.ms ?? 0) / 60_000), 0);
  const actualMinutes = round(orderMinutes + planningMinutes);

  const tokenSources = orderSamples.length
    ? orderSamples.map((s) => (s.tokensUnknown ? null : s.tokens))
    : buildRuns.map((r) => measuredTokens(r.usage));
  const planTokenSources = planRuns.map((r) => measuredTokens(r.usage));
  const allTokenSources = [...tokenSources, ...planTokenSources];
  const anyUnknown = allTokenSources.some((v) => v === null);
  const knownTokens = allTokenSources.filter((v) => v !== null);
  const actualTokens = !anyUnknown && knownTokens.length ? Math.round(knownTokens.reduce((a, b) => a + b, 0)) : null;

  const reportedCosts = [
    ...orderSamples.map((s) => s.cost_usd),
    ...planRuns.map((r) => r.cost_usd),
  ].filter((c) => typeof c === 'number');
  const costUsd = reportedCosts.length ? Math.round(reportedCosts.reduce((a, b) => a + b, 0) * 10000) / 10000 : null;

  const complete = totalOrders > 0 ? doneOrders >= totalOrders : orderSamples.length > 0;
  const estMin = frozen.minutes ?? null;
  const estTok = frozen.tokens ?? null;
  const inMinutesRange = complete && estMin ? actualMinutes >= estMin.lo && actualMinutes <= estMin.hi : null;
  const inTokensRange = complete && estTok && actualTokens !== null
    ? actualTokens >= estTok.lo && actualTokens <= estTok.hi
    : null;

  return {
    featureId: record.id,
    title: record.title,
    handedOffAt: record.handoff.at ?? frozen.capturedAt ?? null,
    method: frozen.method ?? SIZING_METHOD,
    source: frozen.source ?? 'seed',
    model: frozen.model ?? null,
    counts: frozen.counts ?? null,
    estimatedMinutes: estMin,
    estimatedTokens: estTok,
    actualMinutes,
    actualTokens,
    tokensUnknown: anyUnknown || knownTokens.length === 0,
    costUsd,
    completedOrders: doneOrders,
    totalOrders,
    complete,
    inMinutesRange,
    inTokensRange,
  };
}

/** The slices before this round as featureComparison reads a finished one, from what each kept (record.pastSlices). */
export function pastComparisons(record) {
  return (record?.pastSlices ?? []).filter((p) => p.estimate?.minutes).map((p) => {
    const est = p.estimate;
    const minutes = p.actual?.minutes ?? null;
    const tokens = p.actual?.tokens ?? null;
    const orders = p.archived?.plan?.orders ?? [];
    return {
      featureId: record.id, title: `${record.title}, slice ${p.n}`, slice: p.n,
      handedOffAt: p.archived?.handoff?.at ?? null,
      method: SIZING_METHOD, source: null, model: null, counts: null,
      estimatedMinutes: est.minutes, estimatedTokens: est.tokens ?? null,
      actualMinutes: minutes, actualTokens: tokens, tokensUnknown: tokens === null, costUsd: null,
      completedOrders: orders.filter((o) => p.archived.orders?.[o.id]?.state === 'done').length, totalOrders: orders.length,
      complete: Number.isFinite(minutes),
      inMinutesRange: Number.isFinite(minutes) ? minutes >= est.minutes.lo && minutes <= est.minutes.hi : null,
      inTokensRange: est.tokens && tokens !== null ? tokens >= est.tokens.lo && tokens <= est.tokens.hi : null,
    };
  });
}

/** A slice's estimate, frozen at hand-off, beside the time, tokens and reported dollars it took; null without a frozen estimate. */
export function sliceOutcome(record) {
  const c = featureComparison(record);
  return c && {
    estimate: { minutes: c.estimatedMinutes, tokens: c.estimatedTokens },
    actual: { minutes: c.actualMinutes, tokens: c.tokensUnknown ? null : c.actualTokens, costUsd: c.costUsd },
  };
}
