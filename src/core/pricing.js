// Pure pricing evidence, work signatures, scales, actuals, and external history validation.
// Runs in both the server and the browser (no Node APIs).

import {
  Refused,
  actualsFor,
  allDecisions,
  conventionLines,
  formatSize,
  handoffSnapshot,
  planOrders,
  priceScaleFor,
  scenarios,
  targetStates,
  totalsWithScale,
  wireNodes,
} from './record.js';

export const PRICING_VERSION = 1;
export const UNKNOWN = 'unknown';
export const MAX_IMPORT_ITEMS = 500;
export const MAX_IMPORT_BYTES = 512 * 1024;

export const DEFAULT_TSHIRT_SCALE = Object.freeze({
  id: 'tshirt',
  rev: '1',
  name: 'T-shirt sizes',
  baseUnit: 'points',
  bands: [
    { label: 'XS', max: 1 },
    { label: 'S', max: 2 },
    { label: 'M', max: 4 },
    { label: 'L', max: 8 },
    { label: 'XL', max: 13 },
  ],
});

const COMPONENT_KINDS = new Set(['sdk', 'design-system', 'custom', 'none', UNKNOWN]);
const FILES_BANDS = new Set(['0', '1-2', '3-5', '6+', UNKNOWN]);
const ORDINAL_UNITS = /^(?:t-?shirts?|t-?shirt\s+sizes?|shirts?|clothing\s+sizes?|sizes?)$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SAFE_ID = /^[a-z0-9][a-z0-9_-]{0,120}$/;

const round = (n) => Math.round(n * 100) / 100;
const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const refuse = (msg) => { throw new Refused(msg); };
const priceKey = (decisionId, optionId) => (optionId === null ? decisionId : `${decisionId}/${optionId}`);

function hash32(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, '0');
}

function slug(text) {
  return String(text ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

// ---------- scales ----------

/** True when a free-text unit names clothing sizes instead of a numeric quantity. */
export const isOrdinalUnitName = (unit) => ORDINAL_UNITS.test(String(unit ?? '').trim());

/** Validates an ordered price scale against a project's numeric unit. */
export function validateScale(scale, projectUnit = null) {
  const errors = [];
  if (!isObj(scale)) return { ok: false, errors: ['A price scale must be an object.'] };
  const id = typeof scale.id === 'string' ? slug(scale.id) : '';
  const rev = typeof scale.rev === 'string' ? scale.rev.trim() : typeof scale.rev === 'number' ? String(scale.rev) : '';
  const baseUnit = typeof scale.baseUnit === 'string' ? scale.baseUnit.trim() : '';
  if (!id) errors.push('Give the scale an id.');
  if (!rev || rev.length > 40) errors.push('Give the scale a revision.');
  if (!baseUnit) errors.push('Give the scale a numeric base unit such as points or days.');
  else if (isOrdinalUnitName(baseUnit)) errors.push(`"${baseUnit}" cannot be a numeric base unit. Use a numeric unit such as points.`);
  if (projectUnit && baseUnit && baseUnit.toLowerCase() !== String(projectUnit).trim().toLowerCase()) {
    errors.push(`Scale base unit "${baseUnit}" must match the project unit "${projectUnit}".`);
  }
  const rawBands = Array.isArray(scale.bands) ? scale.bands : [];
  if (rawBands.length < 2) errors.push('Define at least two ordered bands with numeric upper bounds.');
  const seen = new Set();
  const bands = [];
  let prev = 0;
  for (let i = 0; i < rawBands.length; i++) {
    const b = rawBands[i];
    const label = typeof b?.label === 'string' ? b.label.trim() : '';
    const max = Number(b?.max);
    if (!label || label.length > 24) errors.push(`Band ${i + 1} needs a short label.`);
    else if (seen.has(label.toLowerCase())) errors.push(`Duplicate band label "${label}".`);
    else seen.add(label.toLowerCase());
    if (!Number.isFinite(max) || max <= 0) errors.push(`Band "${label || i + 1}" needs a positive numeric upper bound.`);
    else if (max <= prev) errors.push(`Band "${label || i + 1}" upper bound (${max}) must be greater than the previous band (${prev}).`);
    else prev = max;
    bands.push({ label, max: round(max) });
  }
  let steps;
  if (scale.steps !== undefined) {
    if (!Array.isArray(scale.steps) || !scale.steps.length || !scale.steps.every((s) => Number.isFinite(Number(s)) && Number(s) > 0)) {
      errors.push('Scale steps must be positive numbers.');
    } else {
      steps = [...new Set(scale.steps.map((s) => round(Number(s))))].sort((a, b) => a - b);
    }
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    scale: {
      id,
      rev,
      ...(typeof scale.name === 'string' && scale.name.trim() ? { name: scale.name.trim() } : {}),
      baseUnit,
      bands,
      ...(steps ? { steps } : {}),
    },
  };
}

/** Scale descriptor normalized for compatibility checks. */
export function scaleDescriptor(unit = 'days', scale = null) {
  const baseUnit = String(scale?.baseUnit ?? unit ?? 'days').trim().toLowerCase();
  const scaleId = scale?.id ? String(scale.id).trim() : null;
  const scaleRev = scaleId && scale?.rev !== undefined && scale?.rev !== null ? String(scale.rev).trim() : null;
  return { unit: baseUnit, scaleId, scaleRev };
}

/**
 * Whether two pricing descriptors share a compatible unit and scale revision.
 * Changing scale ID/revision or unit excludes incompatible examples.
 */
export function isScaleCompatible(a, b) {
  if (!a || !b) return false;
  const uA = String(a.baseUnit ?? a.unit ?? '').trim().toLowerCase();
  const uB = String(b.baseUnit ?? b.unit ?? '').trim().toLowerCase();
  if (!uA || !uB || uA !== uB) return false;
  const idA = a.scaleId ?? a.scale?.id ?? null;
  const idB = b.scaleId ?? b.scale?.id ?? null;
  const revA = idA ? String(a.scaleRev ?? a.scale?.rev ?? '') : null;
  const revB = idB ? String(b.scaleRev ?? b.scale?.rev ?? '') : null;
  if (idA !== idB) return false;
  if (idA && revA !== revB) return false;
  return true;
}

/** Resolves a numeric value or a declared band label (e.g. "M" -> 4) to its numeric quantity. */
export function resolveBandValue(value, scale = null) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null;
    return round(value);
  }
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (/^\d+(?:\.\d+)?$/.test(text)) return round(Number(text));
  if (!scale?.bands?.length) return null;
  const hit = scale.bands.find((b) => b.label.toLowerCase() === text.toLowerCase());
  return hit ? round(Number(hit.max)) : null;
}

/**
 * Sums estimates numerically first (resolving band labels to their declared upper bounds)
 * and labels the total by the smallest fitting band. Never sums ordinals directly.
 */
export function sumOnScale(values, { unit = 'days', scale = null, allowance = null } = {}) {
  const numeric = [];
  for (const item of values ?? []) {
    const n = resolveBandValue(item, scale);
    if (n === null) throw new Error(`Cannot resolve size "${item}" on the current scale.`);
    numeric.push(n);
  }
  const total = round(numeric.reduce((a, b) => a + b, 0));
  const effUnit = scale?.baseUnit ?? unit;
  const label = formatSize(total, { unit: effUnit, scale });
  const allowanceNum = allowance === null || allowance === undefined ? null : resolveBandValue(allowance, scale);
  const allowanceLabel = allowanceNum === null ? null : formatSize(allowanceNum, { unit: effUnit, scale });
  const over = allowanceNum === null ? 0 : Math.max(0, round(total - allowanceNum));
  const summaryLabel = allowanceLabel
    ? (scale?.bands?.length ? `${label} of ${allowanceLabel}` : `${total} of ${allowanceLabel}`)
    : label;
  return {
    total,
    unit: effUnit,
    label,
    allowance: allowanceNum,
    allowanceLabel,
    over,
    summaryLabel,
    mapping: formatScaleMapping(scale, effUnit),
  };
}

/** Floors at zero and snaps to the team's declared scale steps or band upper bounds when configured. */
export function snapToScale(n, scale = null) {
  const floored = Math.max(0, round(Number(n) || 0));
  if (floored === 0) return 0;
  const points = Array.isArray(scale?.steps) && scale.steps.length
    ? [...scale.steps].sort((a, b) => a - b)
    : Array.isArray(scale?.bands) && scale.bands.length
      ? [...scale.bands].map((b) => Number(b.max)).filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b)
      : null;
  if (!points?.length) return floored;
  const maxStep = points.at(-1);
  if (floored > maxStep) return floored;
  let best = points[0];
  let bestDist = Math.abs(floored - best);
  for (const p of points) {
    const dist = Math.abs(floored - p);
    // On an exact tie, snap to the higher step so effort is not understated.
    if (dist < bestDist || (dist === bestDist && p > best)) {
      best = p;
      bestDist = dist;
    }
  }
  return round(best);
}

/** Human-readable scale legend, e.g. "XS ≤ 1, S ≤ 2, M ≤ 4, L ≤ 8, XL ≤ 13 points". */
export function formatScaleMapping(scale, unit = 'points') {
  if (!scale?.bands?.length) return '';
  const bands = [...scale.bands].sort((a, b) => a.max - b.max);
  const baseUnit = scale.baseUnit ?? unit;
  return `${bands.map((b) => `${b.label} <= ${b.max}`).join(', ')} ${baseUnit}`;
}

/** Rich scale summary for top bar, Scope, ready check, and exports. */
export function scaleSummaryFor(record, project = {}, opts = {}) {
  const t = totalsWithScale(record, project, opts);
  const mapping = formatScaleMapping(t.scale, t.unit);
  const numericDetail = t.allowance === null
    ? `${t.slice1} ${t.unit}`
    : `${t.slice1} of ${t.allowance} ${t.unit}${t.over ? ` (${t.over} over)` : ''}`;
  return {
    ...t,
    mapping,
    numericDetail,
    focusDetail: mapping ? `${numericDetail} · ${mapping}` : numericDetail,
  };
}

// ---------- work signatures & price basis ----------

function normalizeFilesBand(raw) {
  if (raw === undefined || raw === null || raw === '') return UNKNOWN;
  const cleaned = String(raw).trim().replace(/[\u2013\u2014]/g, '-');
  if (FILES_BANDS.has(cleaned)) return cleaned;
  const num = Number(cleaned);
  if (Number.isFinite(num) && num >= 0) return filesCountToBand(num);
  return UNKNOWN;
}

export function filesCountToBand(count) {
  if (!Number.isFinite(count) || count < 0) return UNKNOWN;
  if (count === 0) return '0';
  if (count <= 2) return '1-2';
  if (count <= 5) return '3-5';
  return '6+';
}

/** Normalizes a raw work signature; missing or invalid fields become "unknown". */
export function normalizeSignature(raw) {
  if (!isObj(raw)) {
    return { work: UNKNOWN, component: UNKNOWN, newInfra: UNKNOWN, targetFamilies: UNKNOWN, customLayouts: UNKNOWN, newFilesBand: UNKNOWN };
  }
  const rawWork = typeof raw.work === 'string' ? slug(raw.work) : '';
  const work = rawWork && rawWork !== UNKNOWN ? rawWork : UNKNOWN;
  const rawComp = typeof raw.component === 'string' ? raw.component.trim().toLowerCase() : UNKNOWN;
  const component = COMPONENT_KINDS.has(rawComp) ? rawComp : UNKNOWN;
  const newInfra = typeof raw.newInfra === 'boolean' ? raw.newInfra : UNKNOWN;
  const targetFamilies = Number.isInteger(raw.targetFamilies) && raw.targetFamilies >= 0 ? raw.targetFamilies : UNKNOWN;
  const customLayouts = Number.isInteger(raw.customLayouts) && raw.customLayouts >= 0 ? raw.customLayouts : UNKNOWN;
  const newFilesBand = normalizeFilesBand(raw.newFilesBand);
  return { work, component, newInfra, targetFamilies, customLayouts, newFilesBand };
}

/** Only a signature with a known work type can match examples or corrections. */
export const isKnownSignature = (sig) => {
  const norm = normalizeSignature(sig);
  return norm.work !== UNKNOWN;
};

/** Exact canonical key for equality checks, or null when the signature is unknown. */
export function canonicalSignatureKey(sig) {
  const norm = normalizeSignature(sig);
  if (norm.work === UNKNOWN) return null;
  return [
    `work=${norm.work}`,
    `component=${norm.component}`,
    `newInfra=${norm.newInfra}`,
    `targetFamilies=${norm.targetFamilies}`,
    `customLayouts=${norm.customLayouts}`,
    `newFilesBand=${norm.newFilesBand}`,
  ].join('|');
}

/** Safe URL/index identifier for a canonical signature, or null when unknown. */
export function canonicalSignatureId(sig) {
  const key = canonicalSignatureKey(sig);
  if (!key) return null;
  const norm = normalizeSignature(sig);
  return `${norm.work}-${hash32(key)}`;
}

/** Derives available work signature counts from record evidence; marks missing inputs unknown. */
export function deriveWorkSignature(record, decision, option, project = null) {
  const given = isObj(option?.cost?.signature) ? option.cost.signature : {};
  const sig = normalizeSignature(given);

  if (sig.component === UNKNOWN) {
    if (option?.wire) {
      const catalog = record?.stage?.ground?.catalog ?? [];
      const kinds = new Set(wireNodes(option.wire)
        .map((n) => catalog.find((c) => c.node === n.t)?.kind ?? (n.t === 'custom' ? 'custom' : null))
        .filter(Boolean));
      if (kinds.has('custom')) sig.component = 'custom';
      else if (kinds.has('design-system')) sig.component = 'design-system';
      else if (kinds.has('sdk')) sig.component = 'sdk';
    } else if (decision?.kind === 'system') {
      sig.component = 'none';
    }
  }

  if (sig.newInfra === UNKNOWN && Array.isArray(option?.flags)) {
    sig.newInfra = option.flags.includes('new-infrastructure');
  }

  if (sig.targetFamilies === UNKNOWN && project) {
    const states = targetStates(record, project);
    const families = new Set(states.map((s) => s.target).filter(Boolean));
    if (families.size > 0) sig.targetFamilies = families.size;
  }

  if (sig.customLayouts === UNKNOWN && record?.stage?.layout && decision?.id) {
    const screens = (record.stage.layout.screens ?? []).filter((s) => s.scenarios?.includes(decision.id));
    if (screens.length > 0) {
      const uniquePerTarget = screens.reduce((count, sc) => {
        const distinct = (sc.states ?? []).filter((st) => st.screen && !st.same_as).length;
        return count + Math.max(0, distinct - 1);
      }, 0);
      const studioEdits = (record.stage.layout.studio?.edits ?? [])
        .filter((e) => screens.some((sc) => sc.id === e.screen)).length;
      sig.customLayouts = uniquePerTarget + (studioEdits > 0 ? 1 : 0);
    }
  }

  if (sig.newFilesBand === UNKNOWN && record?.stage?.plan && decision?.id) {
    const orders = planOrders(record).filter((o) => o.scenario === decision.id);
    if (orders.length > 0) {
      const files = new Set(orders.flatMap((o) => o.touches ?? []));
      sig.newFilesBand = filesCountToBand(files.size);
    }
  }

  return sig;
}

/** Plain short English summary of a work signature. */
export function describeSignature(raw) {
  const sig = normalizeSignature(raw);
  if (sig.work === UNKNOWN) return 'Unknown work type';
  const parts = [sig.work.replaceAll('-', ' ')];
  if (sig.component !== UNKNOWN) {
    parts.push({ sdk: 'SDK control', 'design-system': 'design system', custom: 'new custom part', none: 'no UI part' }[sig.component]);
  }
  if (sig.newInfra === true) parts.push('new infrastructure');
  else if (sig.newInfra === false) parts.push('existing infrastructure');
  if (sig.targetFamilies !== UNKNOWN) parts.push(`${sig.targetFamilies} ${sig.targetFamilies === 1 ? 'target' : 'targets'}`);
  if (sig.customLayouts !== UNKNOWN && sig.customLayouts > 0) parts.push(`${sig.customLayouts} custom ${sig.customLayouts === 1 ? 'layout' : 'layouts'}`);
  if (sig.newFilesBand !== UNKNOWN) parts.push(`${sig.newFilesBand} files`);
  return parts.join(' · ');
}

/**
 * Combines a base cost with deduplicated additive costs (extra targets, custom layouts,
 * custom parts) so the same work is never counted twice, and writes an inspectable basis.
 */
export function buildPriceBasis({
  base = 0,
  additives = [],
  filesCount = null,
  newFilesCount = null,
  statesCount = null,
  targetFamilies = null,
  customParts = null,
  customLayouts = null,
  nearestExample = null,
  unit = 'points',
} = {}) {
  const seen = new Set();
  const deduped = [];
  for (const item of additives ?? []) {
    if (!item || typeof item.key !== 'string' || !item.key.trim()) continue;
    const key = item.key.trim();
    if (seen.has(key)) continue;
    const cost = Number(item.cost);
    if (!Number.isFinite(cost) || cost < 0) continue;
    seen.add(key);
    deduped.push({ key, label: item.label || key, kind: item.kind || 'additive', cost: round(cost) });
  }
  const baseCost = Math.max(0, round(Number(base) || 0));
  const additiveTotal = round(deduped.reduce((sum, item) => sum + item.cost, 0));
  const total = round(baseCost + additiveTotal);

  const notes = [];
  if (Number.isFinite(filesCount) || Number.isFinite(newFilesCount)) {
    const f = Number.isFinite(filesCount) ? `${filesCount} files` : null;
    const nf = Number.isFinite(newFilesCount) ? `${newFilesCount} new` : null;
    notes.push([f, nf].filter(Boolean).join(', '));
  }
  if (Number.isFinite(statesCount) && statesCount > 0) notes.push(`${statesCount} ${statesCount === 1 ? 'state' : 'states'}`);
  if (Number.isFinite(targetFamilies) && targetFamilies > 0) notes.push(`${targetFamilies} ${targetFamilies === 1 ? 'target' : 'targets'}`);
  if (Number.isFinite(customParts) && customParts > 0) notes.push(`${customParts} custom ${customParts === 1 ? 'part' : 'parts'}`);
  if (Number.isFinite(customLayouts) && customLayouts > 0) notes.push(`${customLayouts} custom ${customLayouts === 1 ? 'layout' : 'layouts'}`);
  if (deduped.length) {
    notes.push(`base ${baseCost} + ${deduped.map((d) => `${d.label} (${d.cost})`).join(', ')}`);
  }
  if (nearestExample && Number.isFinite(nearestExample.planned) && Number.isFinite(nearestExample.actual)) {
    notes.push(`Like ${nearestExample.featureTitle ?? nearestExample.featureId}: planned ${nearestExample.planned}, took ${nearestExample.actual} ${nearestExample.unit ?? unit}`);
  }
  return {
    base: baseCost,
    additives: deduped,
    additiveTotal,
    total,
    summary: notes.join(' · '),
  };
}

// ---------- pricing index & suggestion rule ----------

function median(numbers) {
  if (!numbers.length) return 0;
  const sorted = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : round((sorted[mid - 1] + sorted[mid]) / 2);
}

function findDecisionAndOption(record, decisionId, optionId) {
  const decision = allDecisions(record).find((d) => d.id === decisionId) ?? null;
  if (!decision) return { decision: null, option: null };
  const option = decision.options?.find((o) => o.id === optionId) ?? null;
  return { decision, option };
}

function plannedForActual(record, orderId) {
  const snap = handoffSnapshot(record);
  if (!snap) return { planned: null, signature: null, signatureId: null, mixed: false };
  const scale = snap.pricing?.scale ?? null;
  const unit = snap.pricing?.unit ?? 'days';
  const projectStub = { unit, playbook: scale ? { scale } : {} };

  if (orderId) {
    const order = planOrders(record).find((o) => o.id === orderId);
    if (!order) return { planned: null, signature: null, signatureId: null, mixed: false };
    const scenEntry = order.scenario ? snap.pricing?.optionCosts?.[order.scenario] : null;
    const planned = Number.isFinite(scenEntry?.cost?.n) ? scenEntry.cost.n : (Number.isFinite(order.est) ? order.est : null);
    let sig = null;
    if (order.scenario && scenEntry?.option) {
      const { decision, option } = findDecisionAndOption(record, order.scenario, scenEntry.option);
      if (decision && option) sig = deriveWorkSignature(record, decision, option, projectStub);
    } else if (scenEntry?.cost?.signature) {
      sig = normalizeSignature(scenEntry.cost.signature);
    }
    const sigId = sig ? canonicalSignatureId(sig) : null;
    return { planned, signature: sig && isKnownSignature(sig) ? sig : null, signatureId: sigId, mixed: false };
  }

  // Slice-level actual: determine whether all slice-1 work shares one known signature or is mixed.
  const slice1 = scenarios(record, 1);
  const planned = Number.isFinite(snap.pricing?.slice1) ? snap.pricing.slice1 : null;
  const sigs = [];
  for (const s of slice1) {
    if (s.kind === 'settled') {
      const line = conventionLines(record).find((l) => l.id === s.id);
      const sig = normalizeSignature(line?.cost?.signature);
      sigs.push({ sig, key: canonicalSignatureKey(sig) });
    } else if (s.option) {
      const { decision, option } = findDecisionAndOption(record, s.id, s.option);
      const sig = decision && option ? deriveWorkSignature(record, decision, option, projectStub) : normalizeSignature(null);
      sigs.push({ sig, key: canonicalSignatureKey(sig) });
    }
  }
  const distinctKeys = new Set(sigs.map((x) => x.key).filter(Boolean));
  const mixed = slice1.length > 1 || distinctKeys.size > 1;
  const singleSig = !mixed && sigs.length === 1 && sigs[0].key ? sigs[0].sig : null;
  return {
    planned,
    signature: singleSig,
    signatureId: singleSig ? canonicalSignatureId(singleSig) : null,
    mixed,
  };
}

/**
 * Rebuilds the project pricing index strictly from feature records and logs.
 * Deduplicates by source ID/version. Unknown signatures never enter signature buckets.
 */
export function buildPricingIndex({ projectId = '', records = [], logsByFeature = {}, settings = {} } = {}) {
  const repriceMap = new Map();
  const actualMap = new Map();
  const missingActuals = [];
  const signatures = new Map(); // signatureId -> { signatureId, signatureKey, signature, label }

  const registerSig = (sig) => {
    const key = canonicalSignatureKey(sig);
    if (!key) return null;
    const id = canonicalSignatureId(sig);
    if (!signatures.has(id)) {
      signatures.set(id, { signatureId: id, signatureKey: key, signature: normalizeSignature(sig), label: describeSignature(sig) });
    }
    return { signatureId: id, signatureKey: key, signature: normalizeSignature(sig) };
  };

  for (const record of records) {
    if (!record?.id) continue;
    const logs = logsByFeature[record.id] ?? [];
    const scale = priceScaleFor(record, settings);
    const snap = handoffSnapshot(record);
    const unit = snap?.pricing?.unit ?? settings.unit ?? 'days';
    const scaleId = scale?.id ?? null;
    const scaleRev = scaleId ? String(scale.rev ?? '') : null;

    // 1. Named reprice events from log.jsonl (authoritative history) + record.prices fallback.
    const seenPriceKeys = new Set();
    for (const entry of logs) {
      if (entry?.op !== 'reprice') continue;
      if (!entry.by || !['engineering', 'lead'].includes(entry.seat)) continue;
      const decisionId = entry.args?.decision;
      const optionId = entry.args?.option ?? null;
      if (!decisionId || optionId === null) continue;
      const { decision, option } = findDecisionAndOption(record, decisionId, optionId);
      if (!decision || !option) continue;
      const sig = deriveWorkSignature(record, decision, option, settings);
      const reg = registerSig(sig);
      if (!reg) continue;
      const sourceId = `reprice:${record.id}:${decisionId}/${optionId}:${entry.at}`;
      seenPriceKeys.add(`${decisionId}/${optionId}`);
      repriceMap.set(sourceId, {
        id: sourceId,
        projectId,
        featureId: record.id,
        featureTitle: record.title ?? record.id,
        decisionId,
        optionId,
        optionName: option.name,
        n: round(Number(entry.args.n)),
        why: entry.args.why ?? '',
        by: entry.by,
        seat: entry.seat,
        at: entry.at,
        unit,
        scaleId,
        scaleRev,
        ...reg,
      });
    }

    for (const [key, price] of Object.entries(record.prices ?? {})) {
      if (!key.includes('/') || seenPriceKeys.has(key)) continue;
      const [decisionId, optionId] = key.split('/');
      const { decision, option } = findDecisionAndOption(record, decisionId, optionId);
      if (!decision || !option || !price?.by) continue;
      const sig = deriveWorkSignature(record, decision, option, settings);
      const reg = registerSig(sig);
      if (!reg) continue;
      const sourceId = `reprice:${record.id}:${key}:${price.at ?? record.updated ?? '0'}`;
      repriceMap.set(sourceId, {
        id: sourceId,
        projectId,
        featureId: record.id,
        featureTitle: record.title ?? record.id,
        decisionId,
        optionId,
        optionName: option.name,
        n: round(Number(price.n)),
        why: price.why ?? '',
        by: price.by,
        seat: 'engineering',
        at: price.at ?? record.updated ?? '',
        unit,
        scaleId,
        scaleRev,
        ...reg,
      });
    }

    // 2. Versioned shipped actuals (only active non-superseded entries).
    const activeActuals = actualsFor(record);
    if (record.handoff) {
      if (!activeActuals.length) {
        const info = plannedForActual(record, null);
        const reg = info.signature ? registerSig(info.signature) : null;
        missingActuals.push({
          featureId: record.id,
          featureTitle: record.title ?? record.id,
          releaseId: record.handoff.version ?? null,
          planned: info.planned,
          unit: snap?.pricing?.unit ?? unit,
          scaleId: snap?.pricing?.scale?.id ?? null,
          scaleRev: snap?.pricing?.scale?.id ? String(snap.pricing.scale.rev ?? '') : null,
          handedOffAt: record.handoff.at ?? null,
          mixed: info.mixed,
          signatureId: reg?.signatureId ?? null,
          signatureKey: reg?.signatureKey ?? null,
          status: 'Actual not recorded',
        });
      }
      for (const act of activeActuals) {
        const info = plannedForActual(record, act.orderId ?? null);
        const rawSig = act.signature ?? info.signature;
        const reg = rawSig ? registerSig(rawSig) : null;
        const mixed = typeof act.mixed === 'boolean' ? act.mixed : info.mixed;
        const planned = Number.isFinite(act.planned) ? act.planned : info.planned;
        const sourceId = `actual:${record.id}:${act.releaseId}:${act.orderId ?? 'slice'}:${act.id}`;
        actualMap.set(sourceId, {
          id: sourceId,
          actualId: act.id,
          projectId,
          featureId: record.id,
          featureTitle: record.title ?? record.id,
          releaseId: act.releaseId,
          orderId: act.orderId ?? null,
          planned: Number.isFinite(planned) ? round(planned) : null,
          actual: round(Number(act.amount)),
          unit: act.unit,
          scaleId: act.scaleId ?? snap?.pricing?.scale?.id ?? null,
          scaleRev: (act.scaleId ?? snap?.pricing?.scale?.id) ? String(act.scaleRev ?? snap?.pricing?.scale?.rev ?? '') : null,
          shipDate: act.shipDate,
          evidence: act.evidence,
          by: act.by,
          seat: act.seat,
          at: act.at,
          mixed,
          signatureId: reg?.signatureId ?? null,
          signatureKey: reg?.signatureKey ?? null,
          signature: reg?.signature ?? null,
        });
      }
    }
  }

  const reprices = [...repriceMap.values()].sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const actuals = [...actualMap.values()].sort((a, b) => String(a.shipDate || a.at).localeCompare(String(b.shipDate || b.at)));
  return {
    projectId,
    reprices,
    actuals,
    missingActuals,
    signatures: [...signatures.values()],
  };
}

/** Queries an index for a signatureId and unit/scale compatibility. */
export function queryPricingExamples(index, { signatureId = null, unit = 'days', scale = null, excludeFeatureId = null } = {}) {
  const target = scaleDescriptor(unit, scale);
  const byFeature = (item) => !excludeFeatureId || item.featureId !== excludeFeatureId;
  const compatible = (item) => isScaleCompatible(item, target);

  const matchingReprices = signatureId
    ? (index?.reprices ?? []).filter((r) => r.signatureId === signatureId && compatible(r) && byFeature(r))
    : (index?.reprices ?? []).filter((r) => compatible(r) && byFeature(r));
  const latestReprice = signatureId ? (matchingReprices.at(-1) ?? null) : null;

  const compatibleActuals = (index?.actuals ?? []).filter((a) => compatible(a) && byFeature(a));
  const examples = signatureId
    ? compatibleActuals.filter((a) => !a.mixed && a.signatureId === signatureId)
    : compatibleActuals.filter((a) => !a.mixed);
  const mixedBundles = compatibleActuals.filter((a) => a.mixed);
  const missingActuals = (index?.missingActuals ?? []).filter((m) => compatible(m) && byFeature(m) && (!signatureId || !m.signatureId || m.signatureId === signatureId));

  return {
    signatureId,
    unit: target.unit,
    scale: scale ?? null,
    reprice: latestReprice,
    reprices: matchingReprices,
    examples,
    mixedBundles,
    missingActuals,
  };
}

/**
 * Computes a price suggestion for one option from the project's pricing index.
 * Follows the exact Section E rule:
 * 1. Direct re-pricing on this feature always wins.
 * 2. Unknown signature or mismatched unit/scale never matches by accident.
 * 3. For exact signature, prefer latest named base-price correction; else agent estimate.
 * 4. Apply median observed residual (actual - frozen planned) from compatible non-mixed
 *    finished examples since that baseline ONCE, floor at 0, snap to declared scale.
 * 5. Compute lo/hi from baseline range and observed adjusted values.
 * 6. With no direct comparison, retain agent estimate and mark low confidence.
 */
export function suggestOptionPrice({ record, decision, option, project = {}, index = null }) {
  const key = priceKey(decision.id, option.id);
  const scale = priceScaleFor(record, project);
  const snap = handoffSnapshot(record);
  const unit = snap?.pricing?.unit ?? project.unit ?? 'days';
  const target = scaleDescriptor(unit, scale);
  const sig = deriveWorkSignature(record, decision, option, project);
  const sigId = canonicalSignatureId(sig);
  const sigKey = canonicalSignatureKey(sig);

  // 1. Direct re-pricing on this feature always wins.
  const direct = record?.prices?.[key];
  if (direct) {
    return {
      source: 'direct-reprice',
      n: round(direct.n),
      lo: round(direct.n),
      hi: round(direct.n),
      label: formatSize(direct.n, { unit, scale }),
      unit,
      scaleId: target.scaleId,
      scaleRev: target.scaleRev,
      confidence: 'high',
      basis: direct.why,
      directReprice: { ...direct },
      reprice: null,
      signature: sig,
      signatureId: sigId,
      exampleIds: [],
      exampleCount: 0,
      latestExampleDate: null,
      examples: [],
      mixedBundles: [],
      missingActuals: [],
      changedFromAgent: direct.n !== option.cost.n,
    };
  }

  const baseEst = {
    n: round(Number(option.cost?.n ?? 0)),
    lo: round(Number(option.cost?.lo ?? option.cost?.n ?? 0)),
    hi: round(Number(option.cost?.hi ?? option.cost?.n ?? 0)),
    basis: option.cost?.basis ?? '',
  };

  // 2. Unknown signature cannot match by accident.
  if (!sigId || !sigKey || !index) {
    return {
      source: 'estimate',
      n: baseEst.n,
      lo: baseEst.lo,
      hi: baseEst.hi,
      label: formatSize(baseEst.n, { unit, scale }),
      unit,
      scaleId: target.scaleId,
      scaleRev: target.scaleRev,
      confidence: 'low',
      basis: baseEst.basis,
      directReprice: null,
      reprice: null,
      signature: sig,
      signatureId: sigId,
      exampleIds: [],
      exampleCount: 0,
      latestExampleDate: null,
      examples: [],
      mixedBundles: [],
      missingActuals: [],
      changedFromAgent: false,
    };
  }

  const queried = queryPricingExamples(index, {
    signatureId: sigId,
    unit,
    scale,
    excludeFeatureId: record?.id ?? null,
  });

  // Verify exact canonical signature key as well (guards against any hash collision).
  const latestReprice = queried.reprices.filter((r) => r.signatureKey === sigKey).at(-1) ?? null;
  const baseline = latestReprice
    ? { n: latestReprice.n, lo: latestReprice.n, hi: latestReprice.n, at: latestReprice.at, source: 'reprice' }
    : { n: baseEst.n, lo: baseEst.lo, hi: baseEst.hi, at: null, source: 'estimate' };

  // Compatible non-mixed finished examples since that baseline.
  const sinceBaseline = queried.examples.filter((ex) => {
    if (ex.signatureKey !== sigKey) return false;
    if (!Number.isFinite(ex.planned) || !Number.isFinite(ex.actual)) return false;
    if (!baseline.at) return true;
    const exTime = ex.at || `${ex.shipDate}T23:59:59.999Z`;
    return String(exTime) > String(baseline.at);
  });

  if (!latestReprice && !sinceBaseline.length) {
    return {
      source: 'estimate',
      n: baseEst.n,
      lo: baseEst.lo,
      hi: baseEst.hi,
      label: formatSize(baseEst.n, { unit, scale }),
      unit,
      scaleId: target.scaleId,
      scaleRev: target.scaleRev,
      confidence: 'low',
      basis: baseEst.basis,
      directReprice: null,
      reprice: null,
      signature: sig,
      signatureId: sigId,
      exampleIds: [],
      exampleCount: 0,
      latestExampleDate: null,
      examples: [],
      mixedBundles: queried.mixedBundles,
      missingActuals: queried.missingActuals,
      changedFromAgent: false,
    };
  }

  let n;
  let lo;
  let hi;
  let medianResidual = 0;

  if (sinceBaseline.length) {
    const residuals = sinceBaseline.map((ex) => round(ex.actual - ex.planned));
    medianResidual = median(residuals);
    n = snapToScale(Math.max(0, round(baseline.n + medianResidual)), scale);
    const adjusted = residuals.map((r) => snapToScale(Math.max(0, round(baseline.n + r)), scale));
    const bLo = snapToScale(Math.max(0, baseline.lo), scale);
    const bHi = snapToScale(Math.max(0, baseline.hi), scale);
    lo = Math.min(bLo, n, ...adjusted);
    hi = Math.max(bHi, n, ...adjusted);
  } else {
    n = snapToScale(Math.max(0, baseline.n), scale);
    lo = n;
    hi = n;
  }

  const exampleIds = sinceBaseline.map((ex) => ex.id);
  const latestExampleDate = sinceBaseline.map((ex) => ex.shipDate).filter(Boolean).sort().at(-1) ?? null;
  const confidence = (sinceBaseline.length >= 2 || (latestReprice && sinceBaseline.length >= 1)) ? 'high' : 'medium';

  const basisParts = [];
  if (latestReprice) {
    basisParts.push(`Base ${latestReprice.n} ${unit} from ${latestReprice.by} on ${latestReprice.featureTitle}`);
  } else if (baseEst.basis) {
    basisParts.push(baseEst.basis);
  }
  if (sinceBaseline.length) {
    const latest = sinceBaseline.at(-1);
    basisParts.push(`Like ${latest.featureTitle}: planned ${latest.planned}, took ${latest.actual} ${latest.unit}`);
  }

  return {
    source: latestReprice && sinceBaseline.length ? 'reprice+actuals' : latestReprice ? 'reprice' : 'actuals',
    n,
    lo,
    hi,
    label: formatSize(n, { unit, scale }),
    unit,
    scaleId: target.scaleId,
    scaleRev: target.scaleRev,
    confidence,
    medianResidual,
    basis: basisParts.join(' · '),
    directReprice: null,
    reprice: latestReprice,
    signature: sig,
    signatureId: sigId,
    exampleIds,
    exampleCount: sinceBaseline.length,
    latestExampleDate,
    examples: sinceBaseline,
    mixedBundles: queried.mixedBundles,
    missingActuals: queried.missingActuals,
    changedFromAgent: n !== baseEst.n || lo !== baseEst.lo || hi !== baseEst.hi,
  };
}

/**
 * Pure selector returning the effective option cost on a record:
 * 1. Direct reprice (`record.prices[key]`) wins.
 * 2. Frozen pricing evidence snapshot (`record.pricing.options[key]`) if present.
 * 3. Otherwise the option's agent estimate (`option.cost`).
 */
export function effectiveOptionCost(record, decision, option) {
  const key = priceKey(decision.id, option.id);
  const direct = record?.prices?.[key];
  if (direct) return { n: direct.n, lo: direct.n, hi: direct.n, basis: direct.why, by: direct.by, source: 'direct-reprice', confidence: 'high' };
  const frozen = record?.pricing?.options?.[key];
  if (frozen) return { ...option.cost, n: frozen.n, lo: frozen.lo, hi: frozen.hi, basis: frozen.basis, confidence: frozen.confidence, source: frozen.source, frozenAt: frozen.frozenAt, scaleId: frozen.scaleId, scaleRev: frozen.scaleRev };
  return { ...option.cost, source: 'estimate', confidence: option.cost?.confidence ?? 'low' };
}

// ---------- record operations (pure) ----------

function validDateString(text) {
  if (typeof text !== 'string') return false;
  const trimmed = text.trim();
  if (ISO_DATE.test(trimmed)) {
    const parsed = new Date(`${trimmed}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === trimmed;
  }
  const ts = Date.parse(trimmed);
  return Number.isFinite(ts);
}

/**
 * Pure operation: records shipped actual effort against a released slice or work order.
 * Supports correction by superseding the previous active receipt for the same release/order.
 */
export function recordActualOp(record, releaseId, orderId, amount, unit, shipDate, evidence, who, project = {}) {
  if (!['engineering'].includes(who?.seat)) refuse('Only engineering can record shipped actuals.');
  if (!record?.handoff) refuse('Only a handed-off slice or work order can record an actual.');
  const rel = typeof releaseId === 'string' ? releaseId.trim() : '';
  if (!rel) refuse('Give the release version to record the actual against.');
  if (record.handoff.version && rel !== record.handoff.version) {
    refuse(`Release "${rel}" does not match the handed-off version "${record.handoff.version}".`);
  }
  if (orderId !== null && orderId !== undefined) {
    if (typeof orderId !== 'string' || !orderId.trim()) refuse('Give a valid work order id or null for the whole slice.');
    const orders = planOrders(record);
    if (orders.length && !orders.some((o) => o.id === orderId)) {
      refuse(`There is no work order "${orderId}" on this slice.`);
    }
  }
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount < 0 || numAmount > 10000) {
    refuse('Actual effort must be a number of zero or more.');
  }
  const snap = handoffSnapshot(record);
  const frozenUnit = snap?.pricing?.unit ?? project?.unit ?? 'days';
  const givenUnit = typeof unit === 'string' ? unit.trim() : '';
  if (!givenUnit) refuse('Give the unit for the actual effort.');
  if (givenUnit.toLowerCase() !== String(frozenUnit).trim().toLowerCase()) {
    refuse(`Actual effort must use the hand-off unit "${frozenUnit}", not "${givenUnit}".`);
  }
  if (!validDateString(shipDate)) refuse('Give a valid ship date (YYYY-MM-DD).');
  const note = typeof evidence === 'string' ? evidence.trim() : '';
  if (!note) refuse('Give evidence or a reason for the recorded actual.');
  if (note.length > 2000) refuse('Actual evidence must be 2000 characters or fewer.');

  const next = structuredClone(record);
  next.actuals = Array.isArray(next.actuals) ? next.actuals : [];
  const normOrder = orderId ?? null;
  const prior = actualsFor(next, rel).find((a) => (a.orderId ?? null) === normOrder) ?? null;
  const info = plannedForActual(next, normOrder);
  const frozenScale = snap?.pricing?.scale ?? null;
  const id = `act-${next.actuals.length + 1}`;
  const item = {
    id,
    releaseId: rel,
    orderId: normOrder,
    amount: round(numAmount),
    unit: frozenUnit,
    ...(frozenScale?.id ? { scaleId: frozenScale.id, scaleRev: String(frozenScale.rev ?? '1') } : {}),
    ...(Number.isFinite(info.planned) ? { planned: info.planned } : {}),
    ...(info.signature ? { signature: info.signature, signatureId: info.signatureId } : {}),
    mixed: info.mixed,
    shipDate: ISO_DATE.test(shipDate.trim()) ? shipDate.trim() : new Date(shipDate.trim()).toISOString().slice(0, 10),
    evidence: note,
    by: who.by,
    seat: who.seat,
    at: who.at,
    ...(prior ? { supersedes: prior.id } : {}),
  };
  next.actuals.push(item);
  next.updated = who.at;
  return {
    record: next,
    log: {
      at: who.at,
      by: who.by,
      seat: who.seat,
      op: 'record-actual',
      args: {
        id,
        releaseId: rel,
        orderId: normOrder,
        amount: item.amount,
        unit: item.unit,
        planned: info.planned ?? null,
        shipDate: item.shipDate,
        evidence: note,
        ...(prior ? { supersedes: prior.id } : {}),
      },
    },
  };
}

/**
 * Pure operation: freezes a refreshed pricing-evidence estimate onto an editable option.
 * Never mutates a handed-off record and never overrides a direct engineering reprice.
 */
export function applyRefreshedEstimateOp(record, decisionId, optionId, suggestion, who) {
  if (!['engineering'].includes(who?.seat)) refuse('Only engineering can refresh an option estimate.');
  if (record?.handoff) refuse('A handed-off slice keeps its frozen estimate.');
  const { decision, option } = findDecisionAndOption(record, decisionId, optionId);
  if (!decision) refuse(`There is no decision "${decisionId}".`);
  if (!option) refuse(`Decision "${decisionId}" has no option "${optionId}".`);
  const key = priceKey(decisionId, optionId);
  if (record.prices?.[key]) refuse('Direct engineering re-pricing on this option wins over historical estimates.');

  const next = structuredClone(record);
  next.pricing ??= { v: PRICING_VERSION, options: {} };
  next.pricing.options ??= {};
  const before = next.pricing.options[key] ?? null;
  next.pricing.options[key] = {
    n: suggestion.n,
    lo: suggestion.lo,
    hi: suggestion.hi,
    basis: suggestion.basis,
    confidence: suggestion.confidence,
    source: suggestion.source,
    unit: suggestion.unit,
    scaleId: suggestion.scaleId ?? null,
    scaleRev: suggestion.scaleRev ?? null,
    signatureId: suggestion.signatureId ?? null,
    exampleIds: suggestion.exampleIds ?? [],
    exampleCount: suggestion.exampleCount ?? 0,
    latestExampleDate: suggestion.latestExampleDate ?? null,
    repriceBy: suggestion.reprice?.by ?? null,
    repriceFeatureId: suggestion.reprice?.featureId ?? null,
    frozenAt: who.at,
    by: who.by,
  };
  next.updated = who.at;
  return {
    record: next,
    log: {
      at: who.at,
      by: who.by,
      seat: who.seat,
      op: 'refresh-estimate',
      args: {
        decision: decisionId,
        option: optionId,
        n: suggestion.n,
        lo: suggestion.lo,
        hi: suggestion.hi,
        source: suggestion.source,
        exampleCount: suggestion.exampleCount ?? 0,
      },
      ...(before ? { before } : {}),
    },
  };
}

// ---------- external tracker + source-control history import validation ----------

const SAFE_URL = /^https?:\/\/[^\s@]+$/i;
const PRIVATE_KEY = /(?:api[_-]?key|token|secret|password|passwd|cookie|authorization|credential|private[_-]?key)/i;

function hasForbiddenKeys(value) {
  if (Array.isArray(value)) return value.some(hasForbiddenKeys);
  if (isObj(value)) return Object.entries(value).some(([k, v]) => PRIVATE_KEY.test(k) || hasForbiddenKeys(v));
  return false;
}

/**
 * Validates and normalizes a bounded JSON export of tracker + source-control outcomes.
 * Missing signals (waitDays, reworked, spill, acceptedFirstTime) stay explicitly null (unknown).
 */
export function validateImportedOutcomes(payload, { defaultScale = null } = {}) {
  const errors = [];
  if (!isObj(payload)) return { ok: false, errors: ['Import payload must be a JSON object with an "items" list.'], items: [] };
  if (hasForbiddenKeys(payload)) return { ok: false, errors: ['Import payload cannot include credentials, tokens, or private keys.'], items: [] };
  const rawItems = payload.items;
  if (!Array.isArray(rawItems) || !rawItems.length) {
    return { ok: false, errors: ['Include at least one outcome item in "items".'], items: [] };
  }
  if (rawItems.length > MAX_IMPORT_ITEMS) {
    return { ok: false, errors: [`Import at most ${MAX_IMPORT_ITEMS} items at a time.`], items: [] };
  }
  const source = typeof payload.source === 'string' && payload.source.trim()
    ? payload.source.trim().slice(0, 120)
    : 'Imported history';

  const items = [];
  const seenExternal = new Set();

  for (let i = 0; i < rawItems.length; i++) {
    const row = rawItems[i];
    const at = `Item ${i + 1}`;
    if (!isObj(row)) { errors.push(`${at} must be an object.`); continue; }
    const externalId = typeof row.externalId === 'string' ? row.externalId.trim() : typeof row.id === 'string' ? row.id.trim() : '';
    if (!externalId || externalId.length > 120 || /\p{Cc}/u.test(externalId)) {
      errors.push(`${at} needs a stable externalId.`);
      continue;
    }
    if (seenExternal.has(externalId)) continue; // deduplicate inside same payload
    seenExternal.add(externalId);

    const unit = typeof row.unit === 'string' ? row.unit.trim() : '';
    if (!unit || unit.length > 40) { errors.push(`${at} (${externalId}) needs a unit.`); continue; }
    if (isOrdinalUnitName(unit)) { errors.push(`${at} (${externalId}) cannot use "${unit}" as a numeric unit.`); continue; }

    let size = Number(row.size);
    if (!Number.isFinite(size) && typeof row.size === 'string' && defaultScale) {
      size = resolveBandValue(row.size, defaultScale);
    }
    if (!Number.isFinite(size) || size <= 0 || size > 10000) {
      errors.push(`${at} (${externalId}) needs a positive numeric size.`);
      continue;
    }

    const completedRaw = row.completedAt ?? row.completed;
    if (!validDateString(completedRaw)) {
      errors.push(`${at} (${externalId}) needs a valid completedAt date.`);
      continue;
    }
    const completed = ISO_DATE.test(completedRaw.trim()) ? `${completedRaw.trim()}T12:00:00.000Z` : new Date(completedRaw.trim()).toISOString();

    let link = null;
    if (row.link !== undefined && row.link !== null && row.link !== '') {
      if (typeof row.link !== 'string' || !SAFE_URL.test(row.link.trim()) || row.link.length > 500) {
        errors.push(`${at} (${externalId}) link must be an http or https URL.`);
        continue;
      }
      link = row.link.trim();
    }

    const acceptedFirstTime = typeof row.acceptedFirstTime === 'boolean'
      ? row.acceptedFirstTime
      : typeof row.accepted === 'boolean'
        ? row.accepted
        : null;

    let waitDays = null;
    if (row.waitDays !== undefined && row.waitDays !== null) {
      const w = Number(row.waitDays);
      if (!Number.isFinite(w) || w < 0 || w > 365) {
        errors.push(`${at} (${externalId}) waitDays must be a non-negative number.`);
        continue;
      }
      waitDays = round(w);
    } else if (validDateString(row.handedOffAt) && validDateString(row.firstReviewAt)) {
      const diff = (Date.parse(row.firstReviewAt) - Date.parse(row.handedOffAt)) / 86_400_000;
      if (Number.isFinite(diff) && diff >= 0) waitDays = round(diff);
    }

    let reworked = null;
    if (typeof row.reworked === 'boolean') reworked = row.reworked;
    else if (row.reworked !== undefined && row.reworked !== null) {
      errors.push(`${at} (${externalId}) reworked must be true, false, or null.`);
      continue;
    }

    let spill = null;
    if (typeof row.spill === 'number' && Number.isFinite(row.spill) && row.spill >= 0) spill = Math.round(row.spill);
    else if (typeof row.spill === 'boolean') spill = row.spill ? 1 : 0;
    else if (row.spill !== undefined && row.spill !== null) {
      errors.push(`${at} (${externalId}) spill must be a non-negative number, boolean, or null.`);
      continue;
    }

    const scaleId = typeof row.scaleId === 'string' && row.scaleId.trim() ? slug(row.scaleId) : null;
    const scaleRev = scaleId && row.scaleRev !== undefined && row.scaleRev !== null ? String(row.scaleRev).trim() : null;
    const localFeatureId = typeof row.localFeatureId === 'string' && SAFE_ID.test(row.localFeatureId.trim()) ? row.localFeatureId.trim() : null;
    const localReleaseId = typeof row.localReleaseId === 'string' && row.localReleaseId.trim() ? row.localReleaseId.trim().slice(0, 80) : null;

    items.push({
      externalId,
      title: typeof row.title === 'string' && row.title.trim() ? row.title.trim().slice(0, 200) : externalId,
      link,
      source,
      size: round(size),
      unit,
      scaleId,
      scaleRev,
      completed,
      accepted: acceptedFirstTime,
      waitDays,
      reworked,
      spill,
      localFeatureId,
      localReleaseId,
    });
  }

  return { ok: errors.length === 0, errors, source, items };
}

/** Pure derived view helper for Wave 2/4 `registerDeriveSelector('pricing', derivePricingView)`. */
export function derivePricingView(record, settings = {}) {
  const scale = priceScaleFor(record, settings);
  const summary = scaleSummaryFor(record, settings);
  const activeActuals = actualsFor(record);
  const snap = handoffSnapshot(record);
  const options = {};
  for (const decision of allDecisions(record)) {
    for (const option of decision.options ?? []) {
      const key = priceKey(decision.id, option.id);
      const sig = deriveWorkSignature(record, decision, option, settings);
      options[key] = {
        signature: sig,
        signatureId: canonicalSignatureId(sig),
        signatureLabel: describeSignature(sig),
        effectiveCost: effectiveOptionCost(record, decision, option),
        hasDirectReprice: Boolean(record.prices?.[key]),
        frozenSnapshot: record.pricing?.options?.[key] ?? null,
      };
    }
  }
  return {
    scale,
    summary,
    actuals: activeActuals,
    hasActual: activeActuals.length > 0,
    plannedAtHandoff: snap?.pricing?.slice1 ?? null,
    options,
  };
}
