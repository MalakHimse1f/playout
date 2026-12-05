// Project profile schema, serialization, evidence rules, diff, impact, projections, and render/ready extensions.
// Pure ESM, no Node APIs. Runs identically in the server and in the browser.

import {
  allDecisions,
  assumptions,
  handoffSnapshot,
  profileReference,
  scenarios,
  wireNodes,
  wireParts,
} from './record.js';

export const PROFILE_SCHEMA_VERSION = 1;
export const ENVELOPE_KIND = 'playout-profile-envelope';
export const PROFILE_ROUTES = ['connected', 'import', 'interview', 'correction', 'undo'];
export const FOOTING_KINDS = ['read', 'stated', 'assumed'];
export const CATALOG_KINDS = ['sdk', 'design-system', 'custom'];
export const STACK_CATEGORIES = ['platform', 'framework', 'ui-library', 'analytics', 'flags', 'storage', 'other'];
export const MAX_PROFILE_MARKDOWN_BYTES = 512 * 1024;
export const MAX_FRONT_MATTER_BYTES = 256 * 1024;
export const MAX_ENVELOPE_BYTES = 512 * 1024;
export const DEFAULT_HANDOVER_MAX_AGE_DAYS = 30;
export const DEFAULT_FRESHNESS_INTERVAL_MS = 15 * 60 * 1000;

const ASSUMPTION_SECTIONS = {
  stack: 'stack',
  designSystem: 'designSystem',
  navigation: 'navigation',
  convention: 'conventions',
  conventions: 'conventions',
  risk: 'riskAreas',
  riskArea: 'riskAreas',
  riskAreas: 'riskAreas',
  component: 'catalog',
  catalog: 'catalog',
};

export const profileSectionForAssumption = (kind) => Object.hasOwn(ASSUMPTION_SECTIONS, kind) ? ASSUMPTION_SECTIONS[kind] : null;

export const INTERVIEW_QUESTIONS = [
  {
    id: 'platforms',
    label: 'Which platforms does this app ship to?',
    placeholder: 'iPhone, iPad, Android, Web',
    hint: 'Leave blank or type Unknown if not decided yet.',
  },
  {
    id: 'framework',
    label: 'Native or cross-platform, and which UI framework?',
    placeholder: 'Native SwiftUI on iOS, Jetpack Compose on Android',
    hint: 'Include UI libraries if fixed, such as charts or navigation.',
  },
  {
    id: 'minOS',
    label: 'What are the oldest OS versions supported?',
    placeholder: 'iOS 17, Android 13',
    hint: 'Used to check which platform controls and APIs exist.',
  },
  {
    id: 'designSystem',
    label: 'Design system name and library or docs link',
    placeholder: 'Strength UI (Figma or Storybook URL, or package name)',
    hint: 'Leave blank or Unknown to start from platform defaults.',
  },
  {
    id: 'fixed',
    label: 'Fixed conventions or risk areas',
    placeholder: 'Confirm destructive deletes; privacy sign-off for health data',
    hint: 'Separate multiple rules with semicolons or new lines.',
  },
];

// ---------- deterministic hashing (pure ESM, identical in server and browser) ----------

function djb2(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, '0');
}

function fnv1a(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, '0');
}

function fnv1aSalt(text, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, '0');
}

export function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) out[key] = canonicalValue(value[key]);
    }
    return out;
  }
  return value;
}

/** Stable 24-hex content hash suitable for immutable revision IDs. */
export function stableHash(value) {
  const text = JSON.stringify(canonicalValue(value ?? null));
  return `${djb2(text)}${fnv1a(text)}${fnv1aSalt(text, 0x9e3779b9)}`;
}

/** Short 12-hex hash of a single profile entry's factual fields, stored in record.profileRef.used. */
export function entryValueHash(entry) {
  return stableHash(entry).slice(0, 12);
}

export function slugId(text, fallback = 'item') {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '') || fallback;
}

// ---------- safety checks for portable envelopes and paths ----------

const ABSOLUTE_PATH_RE = /(?:^|[\s"'`(])(?:[A-Za-z]:[\\/]|\\\\[^\\]|\/(?:Users|home|etc|var|tmp|private|opt|root|srv|Volumes|mnt)\/)/;
const SECRET_KEY_RE = /(?:password|passwd|secret|auth[_-]?token|access[_-]?token|refresh[_-]?token|api[_-]?token|bearer[_-]?token|api[_-]?key|private[_-]?key|bearer|cookie|session[_-]?key|access[_-]?key|credential|auth[_-]?header)/i;
const SECRET_VALUE_RE = /(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|Bearer\s+[A-Za-z0-9._-]{16,}|AKIA[0-9A-Z]{16})/;
const FORBIDDEN_ENVELOPE_KEYS = new Set(['sourceBody', 'sourceCode', 'fileContents', 'rawSource', 'commands', 'command', 'shell', 'exec', 'credentials', 'authTokens', 'secrets', 'env']);

export function looksLikeAbsolutePath(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^https?:\/\//i.test(trimmed)) return false;
  if (/^[A-Za-z]:[\\/]/.test(trimmed)) return true;
  if (trimmed.startsWith('\\\\')) return true;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  return ABSOLUTE_PATH_RE.test(trimmed);
}

export function scanUnsafeContent(value, pathPrefix = '', findings = []) {
  if (findings.length >= 20) return findings;
  if (typeof value === 'string') {
    if (SECRET_VALUE_RE.test(value)) {
      findings.push({ path: pathPrefix || 'value', msg: 'Contains credential or token-like content.' });
    }
    if (value.length > 4000) {
      findings.push({ path: pathPrefix || 'value', msg: 'Value is too long; source bodies are not allowed in a profile.' });
    }
    if (looksLikeAbsolutePath(value)) {
      findings.push({ path: pathPrefix || 'value', msg: 'Absolute filesystem paths are not allowed in a portable profile.' });
    }
    return findings;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => scanUnsafeContent(item, `${pathPrefix}[${i}]`, findings));
    return findings;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      const nextPath = pathPrefix ? `${pathPrefix}.${key}` : key;
      if (FORBIDDEN_ENVELOPE_KEYS.has(key) || SECRET_KEY_RE.test(key)) {
        findings.push({ path: nextPath, msg: `Field "${key}" is not allowed in a portable profile.` });
        continue;
      }
      if (key === 'file' || key === 'repo' || key === 'source' || key === 'docs') {
        if (typeof item === 'string' && looksLikeAbsolutePath(item)) {
          findings.push({ path: nextPath, msg: `Field "${key}" must not contain an absolute path.` });
        }
      }
      scanUnsafeContent(item, nextPath, findings);
    }
  }
  return findings;
}

// ---------- evidence & footing ----------

const isNonEmpty = (v) => typeof v === 'string' && v.trim() !== '';
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const dayOf = (iso) => (/^\d{4}-\d{2}-\d{2}/.exec(String(iso ?? ''))?.[0] ?? String(iso ?? ''));
const shortSha = (sha) => (isNonEmpty(sha) ? sha.trim().slice(0, 7) : '');

export function validateEvidence(ev, pathPrefix = 'evidence', errors = []) {
  if (!isObject(ev)) {
    errors.push({ path: pathPrefix, msg: 'Evidence must be an object.' });
    return errors;
  }
  if (!FOOTING_KINDS.includes(ev.kind)) {
    errors.push({ path: `${pathPrefix}.kind`, msg: `Evidence kind must be one of: ${FOOTING_KINDS.join(', ')}.` });
    return errors;
  }
  if (ev.kind === 'read') {
    if (!isNonEmpty(ev.repo)) errors.push({ path: `${pathPrefix}.repo`, msg: 'Read evidence requires repo name.' });
    if (!isNonEmpty(ev.file)) errors.push({ path: `${pathPrefix}.file`, msg: 'Read evidence requires relative file path.' });
    else if (looksLikeAbsolutePath(ev.file) || ev.file.includes('..') || ev.file.includes('\\')) {
      errors.push({ path: `${pathPrefix}.file`, msg: 'Read evidence file must be a relative path.' });
    }
    if (!isNonEmpty(ev.date)) errors.push({ path: `${pathPrefix}.date`, msg: 'Read evidence requires date.' });
    if ((ev.dirty === true || ev.unversioned === true) && isNonEmpty(ev.commit)) {
      errors.push({ path: `${pathPrefix}.commit`, msg: 'A dirty or unversioned file cannot earn a commit citation.' });
    }
    if (ev.commit != null && ev.commit !== '' && !/^[a-f0-9]{7,40}$/i.test(String(ev.commit))) {
      errors.push({ path: `${pathPrefix}.commit`, msg: 'Commit citation must be a git SHA.' });
    }
  } else if (ev.kind === 'stated') {
    if (!isNonEmpty(ev.by)) errors.push({ path: `${pathPrefix}.by`, msg: 'Stated evidence requires who stated it.' });
    if (!isNonEmpty(ev.date)) errors.push({ path: `${pathPrefix}.date`, msg: 'Stated evidence requires date.' });
  } else if (ev.kind === 'assumed') {
    if (!isNonEmpty(ev.basis)) errors.push({ path: `${pathPrefix}.basis`, msg: 'Assumed evidence requires a basis.' });
  }
  return errors;
}

export function normalizeEvidence(ev, fallbackDate) {
  if (!isObject(ev)) return { kind: 'assumed', basis: 'unspecified default' };
  const date = isNonEmpty(ev.date) ? ev.date : (fallbackDate ?? new Date().toISOString().slice(0, 10));
  if (ev.kind === 'read') {
    const dirty = Boolean(ev.dirty);
    const unversioned = Boolean(ev.unversioned);
    // A dirty or unversioned file cannot earn a commit citation.
    const commit = !dirty && !unversioned && isNonEmpty(ev.commit) ? String(ev.commit).trim() : null;
    return {
      kind: 'read',
      repo: String(ev.repo ?? 'repository').trim() || 'repository',
      file: String(ev.file ?? '').replaceAll('\\', '/').replace(/^\.\//, ''),
      commit,
      date: dayOf(date),
      ...(dirty ? { dirty: true } : {}),
      ...(unversioned ? { unversioned: true } : {}),
      ...(ev.imported ? { imported: true } : {}),
      ...(ev.scannedBy ? { scannedBy: String(ev.scannedBy) } : {}),
    };
  }
  if (ev.kind === 'stated') {
    return {
      kind: 'stated',
      by: String(ev.by ?? 'engineering').trim() || 'engineering',
      date: dayOf(date),
      ...(ev.reason ? { reason: String(ev.reason) } : {}),
      ...(ev.priorSource ? { priorSource: ev.priorSource } : {}),
    };
  }
  return {
    kind: 'assumed',
    basis: String(ev.basis ?? 'platform default').trim() || 'platform default',
  };
}

/** Human-readable citation string. No em dashes, plain short English. */
export function formatEvidence(ev) {
  if (!isObject(ev)) return 'Assumed';
  if (ev.kind === 'read') {
    const prefix = ev.imported ? "Engineer's scan" : (ev.dirty || ev.unversioned ? 'Read (working tree)' : 'Read');
    const parts = [prefix, ev.file, ev.commit ? shortSha(ev.commit) : null, dayOf(ev.date)].filter(Boolean);
    return parts.join(' · ');
  }
  if (ev.kind === 'stated') {
    return ['Stated', ev.by, dayOf(ev.date)].filter(Boolean).join(' · ');
  }
  return `Assumed · ${ev.basis || 'platform default'}`;
}

/** Short `ref` string for projecting into legacy stage.ground fields. */
export function evidenceRefString(ev) {
  if (!isObject(ev)) return undefined;
  if (ev.kind === 'read') {
    const prefix = ev.imported ? "Engineer's scan: " : '';
    const bits = [ev.file, ev.commit ? shortSha(ev.commit) : (ev.dirty ? 'uncommitted' : ev.unversioned ? 'unversioned' : null), dayOf(ev.date)].filter(Boolean);
    return `${prefix}${bits.join(', ')}`;
  }
  if (ev.kind === 'stated') return `stated by ${ev.by}, ${dayOf(ev.date)}`;
  return ev.basis || undefined;
}

// ---------- profile normalization & validation ----------

const unknownOr = (value) => (value === undefined || value === null || value === '' ? 'unknown' : value);

export function normalizeCatalogEntry(raw, fallbackDate) {
  const id = slugId(raw?.id || raw?.node || raw?.name, 'component');
  const node = isNonEmpty(raw?.node) ? String(raw.node).trim() : id;
  const name = isNonEmpty(raw?.name) ? String(raw.name).trim() : node;
  const kind = CATALOG_KINDS.includes(raw?.kind) ? raw.kind : 'sdk';
  const evidence = normalizeEvidence(raw?.evidence, fallbackDate);
  const usageCount = typeof raw?.usageCount === 'number' && Number.isFinite(raw.usageCount) && raw.usageCount >= 0
    ? Math.round(raw.usageCount)
    : 'unknown';
  return {
    id,
    node,
    name,
    platform: unknownOr(isNonEmpty(raw?.platform) ? String(raw.platform).trim() : 'unknown'),
    kind,
    source: unknownOr(isNonEmpty(raw?.source) ? String(raw.source).trim() : 'unknown'),
    built_with: isNonEmpty(raw?.built_with) ? String(raw.built_with).trim() : name,
    purpose: unknownOr(isNonEmpty(raw?.purpose) ? String(raw.purpose).trim() : 'unknown'),
    variants: Array.isArray(raw?.variants) ? raw.variants.map(String) : (isNonEmpty(raw?.variants) ? String(raw.variants).trim() : 'unknown'),
    minimum: unknownOr(raw?.minimum),
    growth: unknownOr(isNonEmpty(raw?.growth) ? String(raw.growth).trim() : 'unknown'),
    text: unknownOr(isNonEmpty(raw?.text) ? String(raw.text).trim() : 'unknown'),
    capacity: unknownOr(raw?.capacity),
    placement: Array.isArray(raw?.placement) ? raw.placement.map(String) : (isNonEmpty(raw?.placement) ? String(raw.placement).trim() : 'unknown'),
    states: Array.isArray(raw?.states) ? raw.states.map(String) : (isNonEmpty(raw?.states) ? String(raw.states).trim() : 'unknown'),
    osFloor: unknownOr(isNonEmpty(raw?.osFloor) ? String(raw.osFloor).trim() : 'unknown'),
    usageCount,
    owner: unknownOr(isNonEmpty(raw?.owner) ? String(raw.owner).trim() : 'unknown'),
    limits: isNonEmpty(raw?.limits) ? String(raw.limits).trim() : '',
    evidence,
  };
}

export function normalizeProfile(raw, { computeDigest = true } = {}) {
  const date = isNonEmpty(raw?.date) ? raw.date : new Date().toISOString();
  const stack = (Array.isArray(raw?.stack) ? raw.stack : []).map((line, i) => ({
    id: slugId(line?.id || line?.key || `stack-${i + 1}`, `stack-${i + 1}`),
    key: isNonEmpty(line?.key) ? String(line.key).trim() : (isNonEmpty(line?.label) ? String(line.label).trim() : `Item ${i + 1}`),
    value: isNonEmpty(line?.value) ? String(line.value).trim() : 'unknown',
    category: STACK_CATEGORIES.includes(line?.category) ? line.category : 'other',
    ...(isNonEmpty(line?.platform) ? { platform: String(line.platform).trim() } : {}),
    ...(isNonEmpty(line?.minOS) ? { minOS: String(line.minOS).trim() } : {}),
    ...(isNonEmpty(line?.framework) ? { framework: String(line.framework).trim() } : {}),
    evidence: normalizeEvidence(line?.evidence, date),
  }));

  const dsRaw = isObject(raw?.designSystem) ? raw.designSystem : {};
  const designSystem = {
    name: unknownOr(isNonEmpty(dsRaw.name) ? String(dsRaw.name).trim() : 'unknown'),
    package: unknownOr(isNonEmpty(dsRaw.package) ? String(dsRaw.package).trim() : 'unknown'),
    tokens: unknownOr(isNonEmpty(dsRaw.tokens) ? String(dsRaw.tokens).trim() : 'unknown'),
    docs: unknownOr(isNonEmpty(dsRaw.docs) ? String(dsRaw.docs).trim() : 'unknown'),
    evidence: normalizeEvidence(dsRaw.evidence, date),
  };

  const navRaw = isObject(raw?.navigation) ? raw.navigation : {};
  const navigation = {
    pattern: unknownOr(isNonEmpty(navRaw.pattern) ? String(navRaw.pattern).trim() : 'unknown'),
    places: Array.isArray(navRaw.places) ? navRaw.places.map((p) => String(p).trim()).filter(Boolean) : [],
    evidence: normalizeEvidence(navRaw.evidence, date),
  };

  const conventions = (Array.isArray(raw?.conventions) ? raw.conventions : []).map((c, i) => ({
    id: slugId(c?.id || c?.text || `conv-${i + 1}`, `conv-${i + 1}`),
    text: isNonEmpty(c?.text) ? String(c.text).trim() : 'unknown',
    evidence: normalizeEvidence(c?.evidence, date),
  }));

  const riskAreas = (Array.isArray(raw?.riskAreas) ? raw.riskAreas : []).map((r, i) => {
    if (typeof r === 'string') {
      return {
        id: slugId(r, `risk-${i + 1}`),
        area: r.trim(),
        owner: 'unknown',
        evidence: normalizeEvidence(null, date),
      };
    }
    return {
      id: slugId(r?.id || r?.area || `risk-${i + 1}`, `risk-${i + 1}`),
      area: isNonEmpty(r?.area) ? String(r.area).trim() : 'unknown',
      owner: unknownOr(isNonEmpty(r?.owner) ? String(r.owner).trim() : 'unknown'),
      evidence: normalizeEvidence(r?.evidence, date),
    };
  });

  const catalog = (Array.isArray(raw?.catalog) ? raw.catalog : []).map((entry) => normalizeCatalogEntry(entry, date));

  const profile = {
    v: PROFILE_SCHEMA_VERSION,
    appId: isNonEmpty(raw?.appId) ? String(raw.appId).trim() : 'app',
    appName: isNonEmpty(raw?.appName) ? String(raw.appName).trim() : 'App',
    route: PROFILE_ROUTES.includes(raw?.route) ? raw.route : 'interview',
    date,
    author: isNonEmpty(raw?.author) ? String(raw.author).trim() : 'Playout',
    reason: isNonEmpty(raw?.reason) ? String(raw.reason).trim() : 'Initial profile',
    parentDigest: isNonEmpty(raw?.parentDigest) ? String(raw.parentDigest).trim() : null,
    ...(isObject(raw?.sourceMeta) ? { sourceMeta: raw.sourceMeta } : {}),
    stack,
    designSystem,
    navigation,
    conventions,
    riskAreas,
    ...(isObject(raw?.supports) ? { supports: raw.supports } : {}),
    ...(isObject(raw?.fixed) ? { fixed: raw.fixed } : {}),
    catalog,
  };

  if (computeDigest) {
    profile.digest = computeProfileDigest(profile);
  } else if (isNonEmpty(raw?.digest)) {
    profile.digest = String(raw.digest).trim();
  }
  return profile;
}

/** Deterministic content digest of a profile revision (excluding `digest` itself). */
export function computeProfileDigest(profile) {
  const { digest: _ignored, ...rest } = profile ?? {};
  return stableHash(rest);
}

export function validateProfile(profile) {
  const errors = [];
  if (!isObject(profile)) return { ok: false, errors: [{ path: '', msg: 'Profile must be an object.' }] };
  if (profile.v !== PROFILE_SCHEMA_VERSION) errors.push({ path: 'v', msg: `Expected schema version ${PROFILE_SCHEMA_VERSION}.` });
  if (!isNonEmpty(profile.appId)) errors.push({ path: 'appId', msg: 'appId is required.' });
  if (!isNonEmpty(profile.appName)) errors.push({ path: 'appName', msg: 'appName is required.' });
  if (!PROFILE_ROUTES.includes(profile.route)) errors.push({ path: 'route', msg: `route must be one of: ${PROFILE_ROUTES.join(', ')}.` });
  if (!isNonEmpty(profile.date)) errors.push({ path: 'date', msg: 'UTC date is required.' });
  if (!isNonEmpty(profile.author)) errors.push({ path: 'author', msg: 'author is required.' });
  if (!isNonEmpty(profile.reason)) errors.push({ path: 'reason', msg: 'reason is required.' });

  if (!Array.isArray(profile.stack)) errors.push({ path: 'stack', msg: 'stack must be a list.' });
  else {
    const seen = new Set();
    profile.stack.forEach((item, i) => {
      if (!isNonEmpty(item?.id)) errors.push({ path: `stack[${i}].id`, msg: 'Stack entry id is required.' });
      else if (seen.has(item.id)) errors.push({ path: `stack[${i}].id`, msg: `Duplicate stack entry id "${item.id}".` });
      else seen.add(item.id);
      if (!isNonEmpty(item?.key)) errors.push({ path: `stack[${i}].key`, msg: 'Stack entry key is required.' });
      if (!isNonEmpty(item?.value)) errors.push({ path: `stack[${i}].value`, msg: 'Stack entry value is required.' });
      validateEvidence(item?.evidence, `stack[${i}].evidence`, errors);
    });
  }

  if (!isObject(profile.designSystem)) errors.push({ path: 'designSystem', msg: 'designSystem is required.' });
  else validateEvidence(profile.designSystem.evidence, 'designSystem.evidence', errors);

  if (!isObject(profile.navigation)) errors.push({ path: 'navigation', msg: 'navigation is required.' });
  else {
    if (!Array.isArray(profile.navigation.places)) errors.push({ path: 'navigation.places', msg: 'navigation.places must be a list.' });
    validateEvidence(profile.navigation.evidence, 'navigation.evidence', errors);
  }

  if (!Array.isArray(profile.conventions)) errors.push({ path: 'conventions', msg: 'conventions must be a list.' });
  else {
    const seen = new Set();
    profile.conventions.forEach((c, i) => {
      if (!isNonEmpty(c?.id)) errors.push({ path: `conventions[${i}].id`, msg: 'Convention id is required.' });
      else if (seen.has(c.id)) errors.push({ path: `conventions[${i}].id`, msg: `Duplicate convention id "${c.id}".` });
      else seen.add(c.id);
      if (!isNonEmpty(c?.text)) errors.push({ path: `conventions[${i}].text`, msg: 'Convention text is required.' });
      validateEvidence(c?.evidence, `conventions[${i}].evidence`, errors);
    });
  }

  if (!Array.isArray(profile.riskAreas)) errors.push({ path: 'riskAreas', msg: 'riskAreas must be a list.' });
  else {
    profile.riskAreas.forEach((r, i) => {
      if (!isNonEmpty(r?.id)) errors.push({ path: `riskAreas[${i}].id`, msg: 'Risk area id is required.' });
      if (!isNonEmpty(r?.area)) errors.push({ path: `riskAreas[${i}].area`, msg: 'Risk area name is required.' });
      validateEvidence(r?.evidence, `riskAreas[${i}].evidence`, errors);
    });
  }

  if (!Array.isArray(profile.catalog)) errors.push({ path: 'catalog', msg: 'catalog must be a list.' });
  else {
    const seen = new Set();
    profile.catalog.forEach((c, i) => {
      if (!isNonEmpty(c?.id)) errors.push({ path: `catalog[${i}].id`, msg: 'Catalog entry id is required.' });
      else if (seen.has(c.id)) errors.push({ path: `catalog[${i}].id`, msg: `Duplicate catalog entry id "${c.id}".` });
      else seen.add(c.id);
      if (!isNonEmpty(c?.node)) errors.push({ path: `catalog[${i}].node`, msg: 'Catalog node is required.' });
      if (!isNonEmpty(c?.name)) errors.push({ path: `catalog[${i}].name`, msg: 'Catalog name is required.' });
      if (!CATALOG_KINDS.includes(c?.kind)) errors.push({ path: `catalog[${i}].kind`, msg: `Catalog kind must be one of: ${CATALOG_KINDS.join(', ')}.` });
      validateEvidence(c?.evidence, `catalog[${i}].evidence`, errors);
    });
  }

  return { ok: errors.length === 0, errors };
}

/** Validates a portable JSON envelope from `playout profile scan --out` before import. */
export function validatePortableEnvelope(envelope) {
  const errors = [];
  if (!isObject(envelope)) return { ok: false, errors: [{ path: '', msg: 'Import data must be a JSON object.' }] };
  const serialized = JSON.stringify(envelope);
  if (serialized.length > MAX_ENVELOPE_BYTES) {
    return { ok: false, errors: [{ path: '', msg: `Profile import exceeds the ${Math.round(MAX_ENVELOPE_BYTES / 1024)} KB limit.` }] };
  }
  if (envelope.v !== PROFILE_SCHEMA_VERSION) errors.push({ path: 'v', msg: `Expected envelope version ${PROFILE_SCHEMA_VERSION}.` });
  if (envelope.kind !== ENVELOPE_KIND) errors.push({ path: 'kind', msg: `Expected kind "${ENVELOPE_KIND}".` });
  if (!isObject(envelope.evidenceMeta)) errors.push({ path: 'evidenceMeta', msg: 'evidenceMeta is required.' });
  else {
    if (!isNonEmpty(envelope.evidenceMeta.scannedAt)) errors.push({ path: 'evidenceMeta.scannedAt', msg: 'evidenceMeta.scannedAt is required.' });
    if (!isNonEmpty(envelope.evidenceMeta.repoName)) errors.push({ path: 'evidenceMeta.repoName', msg: 'evidenceMeta.repoName is required.' });
  }
  const unsafe = scanUnsafeContent(envelope);
  errors.push(...unsafe);

  const candidate = normalizeProfile({
    v: PROFILE_SCHEMA_VERSION,
    appId: envelope.appId || 'app',
    appName: envelope.appName || envelope.evidenceMeta?.repoName || 'App',
    route: 'import',
    date: envelope.evidenceMeta?.scannedAt || new Date().toISOString(),
    author: envelope.evidenceMeta?.scannedBy || 'Engineer',
    reason: 'Imported scan',
    parentDigest: null,
    sourceMeta: envelope.evidenceMeta,
    stack: envelope.stack,
    designSystem: envelope.designSystem,
    navigation: envelope.navigation,
    conventions: envelope.conventions,
    riskAreas: envelope.riskAreas,
    supports: envelope.supports,
    fixed: envelope.fixed,
    catalog: envelope.catalog,
  }, { computeDigest: false });

  const profileCheck = validateProfile(candidate);
  errors.push(...profileCheck.errors);
  return { ok: errors.length === 0, errors };
}

/** Converts a validated portable envelope into a profile revision ready for review/diff, marking read lines as imported. */
export function profileFromEnvelope(envelope, { appId, appName, parentDigest = null, importedAt, importedBy } = {}) {
  const meta = isObject(envelope.evidenceMeta) ? envelope.evidenceMeta : {};
  const markImported = (ev) => {
    if (!isObject(ev)) return ev;
    if (ev.kind === 'read') {
      return {
        ...ev,
        imported: true,
        ...(meta.scannedBy ? { scannedBy: meta.scannedBy } : {}),
      };
    }
    return ev;
  };
  return normalizeProfile({
    v: PROFILE_SCHEMA_VERSION,
    appId: appId || envelope.appId || 'app',
    appName: appName || envelope.appName || meta.repoName || 'App',
    route: 'import',
    date: importedAt || new Date().toISOString(),
    author: importedBy || meta.scannedBy || 'Engineer',
    reason: `Imported engineer's scan (${dayOf(meta.scannedAt || importedAt || new Date().toISOString())})`,
    parentDigest,
    sourceMeta: {
      repoName: meta.repoName || envelope.appName || 'repository',
      commit: meta.dirty ? null : (meta.commit ?? null),
      dirty: Boolean(meta.dirty),
      scannedAt: meta.scannedAt || new Date().toISOString(),
      scannedBy: meta.scannedBy || 'Engineer',
      imported: true,
    },
    stack: (envelope.stack ?? []).map((s) => ({ ...s, evidence: markImported(s.evidence) })),
    designSystem: envelope.designSystem ? { ...envelope.designSystem, evidence: markImported(envelope.designSystem.evidence) } : undefined,
    navigation: envelope.navigation ? { ...envelope.navigation, evidence: markImported(envelope.navigation.evidence) } : undefined,
    conventions: (envelope.conventions ?? []).map((c) => ({ ...c, evidence: markImported(c.evidence) })),
    riskAreas: (envelope.riskAreas ?? []).map((r) => ({ ...r, evidence: markImported(r.evidence) })),
    supports: envelope.supports,
    fixed: envelope.fixed,
    catalog: (envelope.catalog ?? []).map((c) => ({ ...c, evidence: markImported(c.evidence) })),
  });
}

// ---------- Markdown with bounded JSON front matter (no YAML dependency) ----------

export function serializeProfileMarkdown(profile) {
  const { catalog: _catalog, ...meta } = profile;
  const frontMatter = JSON.stringify({
    ...meta,
    catalogCount: Array.isArray(profile.catalog) ? profile.catalog.length : 0,
  }, null, 2);

  const lines = [
    '---',
    frontMatter,
    '---',
    '',
    `# Project profile: ${profile.appName}`,
    '',
    profileFootingLine(profile),
    '',
    `- Revision: \`${profile.digest ?? 'draft'}\``,
    `- Route: ${routeLabel(profile.route)}`,
    `- Recorded: ${dayOf(profile.date)} by ${profile.author}`,
    `- Reason: ${profile.reason}`,
    ...(profile.parentDigest ? [`- Parent revision: \`${profile.parentDigest}\``] : []),
    '',
    '## Stack',
    '',
    ...(profile.stack.length
      ? profile.stack.map((s) => `- **${s.key}**: ${s.value} (${formatEvidence(s.evidence)})`)
      : ['- No stack entries recorded yet.']),
    '',
    '## Design system',
    '',
    `- Name: ${profile.designSystem.name}`,
    `- Package: ${profile.designSystem.package}`,
    `- Tokens: ${profile.designSystem.tokens}`,
    `- Docs: ${profile.designSystem.docs}`,
    `- Evidence: ${formatEvidence(profile.designSystem.evidence)}`,
    '',
    '## Navigation',
    '',
    `- Pattern: ${profile.navigation.pattern}`,
    `- Top-level places: ${profile.navigation.places.length ? profile.navigation.places.join(', ') : 'unknown'}`,
    `- Evidence: ${formatEvidence(profile.navigation.evidence)}`,
    '',
    '## Conventions',
    '',
    ...(profile.conventions.length
      ? profile.conventions.map((c) => `- \`${c.id}\`: ${c.text} (${formatEvidence(c.evidence)})`)
      : ['- None recorded yet.']),
    '',
    '## Sign-off and risk areas',
    '',
    ...(profile.riskAreas.length
      ? profile.riskAreas.map((r) => `- **${r.area}** (owner: ${r.owner}) (${formatEvidence(r.evidence)})`)
      : ['- None recorded yet.']),
    '',
    '## Component catalog',
    '',
    `Stored in \`catalog.json\` (${profile.catalog.length} ${profile.catalog.length === 1 ? 'entry' : 'entries'}).`,
    '',
  ];
  return `${lines.join('\n')}`;
}

export function parseProfileMarkdown(text) {
  if (typeof text !== 'string') throw new Error('PROFILE.md must be text.');
  if (text.length > MAX_PROFILE_MARKDOWN_BYTES) throw new Error('PROFILE.md exceeds the maximum allowed size.');
  const normalized = text.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) throw new Error('PROFILE.md must start with a JSON front matter fence (---).');
  const end = normalized.indexOf('\n---\n', 4);
  const altEnd = end === -1 && normalized.endsWith('\n---') ? normalized.length - 4 : end;
  if (altEnd === -1) throw new Error('PROFILE.md is missing the closing front matter fence (---).');
  const rawJson = normalized.slice(4, altEnd).trim();
  if (rawJson.length > MAX_FRONT_MATTER_BYTES) throw new Error('PROFILE.md front matter exceeds the maximum allowed size.');
  let meta;
  try {
    meta = JSON.parse(rawJson);
  } catch (error) {
    throw new Error(`PROFILE.md front matter is not valid JSON (${error.message}).`);
  }
  const body = normalized.slice(altEnd + 5).trim();
  return { meta, body };
}

export function serializeCatalogJson(profile) {
  return `${JSON.stringify({
    v: PROFILE_SCHEMA_VERSION,
    appId: profile.appId,
    digest: profile.digest,
    entries: profile.catalog,
  }, null, 2)}\n`;
}

// ---------- footing & route labels ----------

export function routeLabel(route) {
  if (route === 'connected') return 'Connected';
  if (route === 'import') return "Engineer's scan";
  if (route === 'interview') return 'Interview';
  if (route === 'correction') return 'Correction';
  if (route === 'undo') return 'Restored revision';
  return 'Profile';
}

export function profileFootingLine(profile) {
  if (!profile) return 'No project profile yet. Components are assumed from defaults.';
  const readEntries = [
    ...(profile.stack ?? []),
    ...(profile.catalog ?? []),
    ...(profile.conventions ?? []),
  ].map((item) => item?.evidence).filter((e) => e?.kind === 'read');
  const imported = profile.route === 'import' || profile.sourceMeta?.imported || readEntries.some((e) => e.imported);
  const firstRead = readEntries[0];
  const repo = profile.sourceMeta?.repoName || firstRead?.repo || profile.appName || 'the project';
  const commit = profile.sourceMeta?.dirty ? null : (profile.sourceMeta?.commit || firstRead?.commit || null);
  const date = dayOf(profile.sourceMeta?.scannedAt || firstRead?.date || profile.date);

  if (imported) {
    const shaPart = commit ? ` at ${shortSha(commit)}` : '';
    return `Components from Engineer's scan of ${repo}${shaPart}, ${date}.`;
  }
  if (readEntries.length > 0) {
    const shaPart = commit ? ` at ${shortSha(commit)}` : ' (working tree)';
    return `Components read from ${repo}${shaPart}, ${date}.`;
  }
  const stackSummary = (profile.stack ?? [])
    .filter((s) => s.value && s.value !== 'unknown')
    .slice(0, 2)
    .map((s) => s.value)
    .join(' and ');
  if (stackSummary) {
    return `No repository was read. Stack stated (${stackSummary}); components are assumed from defaults.`;
  }
  return 'No repository was read. Components are assumed from platform defaults.';
}

// ---------- projection into legacy stage.ground shape (with preferences overlay) ----------

/**
 * Projects a pinned project profile into the legacy `stage.ground` shape used by Research, Decisions, Layout,
 * Plan, measurement, and exports. Component preferences (`preferences`) sit as an overlay and never overwrite
 * catalog facts.
 */
export function projectProfileToGround(profile, { preferences = {} } = {}) {
  if (!profile) return null;
  const prefEntries = isObject(preferences) ? preferences : {};
  const prefByNode = new Map();
  for (const [key, pref] of Object.entries(prefEntries)) {
    const parts = key.split('/');
    const partId = parts.at(-1);
    if (partId && pref) prefByNode.set(partId, pref);
  }

  const stack = (profile.stack ?? []).map((s) => ({
    k: s.key,
    v: s.value,
    footing: s.evidence?.kind ?? 'assumed',
    ...(evidenceRefString(s.evidence) ? { ref: evidenceRefString(s.evidence) } : {}),
  }));
  if (profile.designSystem && profile.designSystem.name !== 'unknown') {
    stack.push({
      k: 'Design system',
      v: [profile.designSystem.name, profile.designSystem.package !== 'unknown' ? profile.designSystem.package : null].filter(Boolean).join(' · '),
      footing: profile.designSystem.evidence?.kind ?? 'assumed',
      ...(evidenceRefString(profile.designSystem.evidence) ? { ref: evidenceRefString(profile.designSystem.evidence) } : {}),
    });
  }

  const catalog = (profile.catalog ?? []).map((entry) => {
    const pref = prefByNode.get(entry.node) ?? prefByNode.get(entry.id);
    const builtWith = pref?.built_with || entry.built_with;
    const footing = pref ? 'stated' : (entry.evidence?.kind ?? 'assumed');
    const ref = pref
      ? `preference overlay${pref.by ? ` by ${pref.by}` : ''}`
      : evidenceRefString(entry.evidence);
    const limitsParts = [
      entry.limits,
      entry.osFloor && entry.osFloor !== 'unknown' ? `Since ${entry.osFloor}.` : '',
    ].filter(Boolean);
    return {
      node: entry.node,
      name: entry.name,
      built_with: builtWith,
      kind: CATALOG_KINDS.includes(entry.kind) ? entry.kind : 'sdk',
      ...(limitsParts.length ? { limits: limitsParts.join(' ') } : {}),
      footing,
      ...(ref ? { ref } : {}),
    };
  });

  const conventions = (profile.conventions ?? []).map((c) => ({
    id: c.id,
    text: c.text,
    footing: c.evidence?.kind ?? 'assumed',
    ...(evidenceRefString(c.evidence) ? { ref: evidenceRefString(c.evidence) } : {}),
  }));

  return {
    footing_line: profileFootingLine(profile),
    stack,
    navigation: {
      pattern: profile.navigation?.pattern || 'unknown',
      places: profile.navigation?.places ?? [],
      footing: profile.navigation?.evidence?.kind ?? 'assumed',
      ...(evidenceRefString(profile.navigation?.evidence) ? { ref: evidenceRefString(profile.navigation?.evidence) } : {}),
    },
    catalog,
    conventions,
    ...(profile.supports ? { supports: profile.supports } : {}),
    ...(profile.fixed ? { fixed: profile.fixed } : {}),
    risk_areas: (profile.riskAreas ?? []).map((r) => r.area),
    notes: [`Projected from project profile revision ${profile.digest ?? 'current'}.`],
  };
}

// ---------- interview builder (5 questions + built-in kit defaults) ----------

const isUnknownAnswer = (value) => !isNonEmpty(value) || /^unknown$/i.test(String(value).trim());

export function buildInterviewProfile({
  appId,
  appName,
  answers = {},
  kitCatalog = [],
  kitName = 'platform defaults',
  kitPlatform = null,
  by = 'Product',
  date = new Date().toISOString(),
  parentDigest = null,
}) {
  const day = dayOf(date);
  const stated = { kind: 'stated', by, date: day };
  const assumed = (basis) => ({ kind: 'assumed', basis });

  const platforms = isUnknownAnswer(answers.platforms) ? null : String(answers.platforms).trim();
  const framework = isUnknownAnswer(answers.framework) ? null : String(answers.framework).trim();
  const minOS = isUnknownAnswer(answers.minOS) ? null : String(answers.minOS).trim();
  const designSystem = isUnknownAnswer(answers.designSystem) ? null : String(answers.designSystem).trim();
  const fixedRaw = isUnknownAnswer(answers.fixed) ? null : String(answers.fixed).trim();

  const stack = [
    {
      id: 'platforms',
      key: 'Platforms',
      value: platforms ?? 'unknown',
      category: 'platform',
      evidence: platforms ? stated : assumed(`Defaults from ${kitName}`),
    },
    {
      id: 'ui-framework',
      key: 'UI framework',
      value: framework ?? 'unknown',
      category: 'framework',
      ...(framework ? { framework } : {}),
      evidence: framework ? stated : assumed(`Defaults from ${kitName}`),
    },
    {
      id: 'oldest-os',
      key: 'Oldest OS versions',
      value: minOS ?? 'unknown',
      category: 'platform',
      ...(minOS ? { minOS } : {}),
      evidence: minOS ? stated : assumed(`Defaults from ${kitName}`),
    },
  ];

  const dsUrlMatch = designSystem ? /https?:\/\/\S+/.exec(designSystem) : null;
  const dsName = designSystem ? designSystem.replace(/https?:\/\/\S+/, '').replace(/[()]/g, '').trim() || designSystem : 'unknown';
  const dsObj = {
    name: dsName,
    package: 'unknown',
    tokens: 'unknown',
    docs: dsUrlMatch ? dsUrlMatch[0] : 'unknown',
    evidence: designSystem ? stated : assumed(`Platform defaults (${kitName})`),
  };

  const fixedLines = fixedRaw
    ? fixedRaw.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean)
    : [];
  const conventions = fixedLines.map((text, i) => ({
    id: slugId(text, `fixed-${i + 1}`),
    text,
    evidence: stated,
  }));

  const riskAreas = fixedLines
    .filter((line) => /sign-?off|privacy|security|billing|health|auth|compliance|risk/i.test(line))
    .map((area, i) => ({
      id: slugId(area, `risk-${i + 1}`),
      area,
      owner: 'unknown',
      evidence: stated,
    }));

  const catalog = (kitCatalog ?? []).map((entry) => normalizeCatalogEntry({
    id: entry.node,
    node: entry.node,
    name: entry.name,
    platform: entry.platform || kitPlatform || platforms || 'unknown',
    kind: entry.kind || 'sdk',
    source: kitName,
    built_with: entry.built_with,
    purpose: entry.name,
    variants: entry.drawing?.variant ? [entry.drawing.variant] : 'unknown',
    minimum: entry.size ? `${entry.size.w} x ${entry.size.h}` : 'unknown',
    growth: entry.size?.grow ?? 'unknown',
    text: 'unknown',
    capacity: 'unknown',
    placement: 'unknown',
    states: entry.drawing?.states ?? 'unknown',
    osFloor: minOS || 'unknown',
    usageCount: 'unknown',
    owner: 'unknown',
    limits: entry.limits || '',
    evidence: assumed(`${kitName} standard control`),
  }, date));

  return normalizeProfile({
    v: PROFILE_SCHEMA_VERSION,
    appId,
    appName,
    route: 'interview',
    date,
    author: by,
    reason: 'Five-question interview',
    parentDigest,
    stack,
    designSystem: dsObj,
    navigation: {
      pattern: 'unknown',
      places: [],
      evidence: assumed(`Standard navigation for ${kitName}`),
    },
    conventions,
    riskAreas,
    catalog,
  });
}

// ---------- profile diff, impact, correction, undo ----------

function keyedMap(profile) {
  const map = new Map();
  if (!profile) return map;
  for (const s of profile.stack ?? []) {
    map.set(`stack:${s.id}`, {
      section: 'stack',
      id: s.id,
      entryKey: `stack:${s.id}`,
      label: s.key,
      summary: s.value,
      value: s,
      evidence: s.evidence,
    });
  }
  if (profile.designSystem) {
    const ds = profile.designSystem;
    map.set('designSystem:main', {
      section: 'designSystem',
      id: 'main',
      entryKey: 'designSystem:main',
      label: 'Design system',
      summary: [ds.name, ds.package !== 'unknown' ? ds.package : null, ds.tokens !== 'unknown' ? ds.tokens : null].filter(Boolean).join(' · '),
      value: ds,
      evidence: ds.evidence,
    });
  }
  if (profile.navigation) {
    const nav = profile.navigation;
    map.set('navigation:main', {
      section: 'navigation',
      id: 'main',
      entryKey: 'navigation:main',
      label: 'Navigation',
      summary: [nav.pattern, nav.places?.length ? nav.places.join(', ') : null].filter(Boolean).join(' · '),
      value: nav,
      evidence: nav.evidence,
    });
  }
  for (const c of profile.conventions ?? []) {
    map.set(`convention:${c.id}`, {
      section: 'conventions',
      id: c.id,
      entryKey: `convention:${c.id}`,
      label: `Convention · ${c.id}`,
      summary: c.text,
      value: c,
      evidence: c.evidence,
    });
  }
  for (const r of profile.riskAreas ?? []) {
    map.set(`risk:${r.id}`, {
      section: 'riskAreas',
      id: r.id,
      entryKey: `risk:${r.id}`,
      label: `Sign-off · ${r.area}`,
      summary: `${r.area} (owner: ${r.owner})`,
      value: r,
      evidence: r.evidence,
    });
  }
  for (const c of profile.catalog ?? []) {
    map.set(`catalog:${c.id}`, {
      section: 'catalog',
      id: c.id,
      entryKey: `catalog:${c.id}`,
      label: `${c.name} (${c.node})`,
      summary: [c.built_with, c.limits].filter(Boolean).join(' · '),
      value: c,
      evidence: c.evidence,
    });
  }
  return map;
}

export function diffProfiles(before, after) {
  const prev = keyedMap(before);
  const next = keyedMap(after);
  const added = [];
  const removed = [];
  const changed = [];
  let unchangedCount = 0;

  for (const [key, item] of next) {
    const old = prev.get(key);
    if (!old) {
      added.push({
        entryKey: key,
        section: item.section,
        id: item.id,
        label: item.label,
        before: null,
        after: item.summary,
        beforeEvidence: null,
        afterEvidence: item.evidence,
      });
    } else if (entryValueHash(old.value) !== entryValueHash(item.value)) {
      changed.push({
        entryKey: key,
        section: item.section,
        id: item.id,
        label: item.label,
        before: old.summary,
        after: item.summary,
        beforeEvidence: old.evidence,
        afterEvidence: item.evidence,
      });
    } else {
      unchangedCount += 1;
    }
  }
  for (const [key, old] of prev) {
    if (!next.has(key)) {
      removed.push({
        entryKey: key,
        section: old.section,
        id: old.id,
        label: old.label,
        before: old.summary,
        after: null,
        beforeEvidence: old.evidence,
        afterEvidence: null,
      });
    }
  }

  return {
    added,
    removed,
    changed,
    unchangedCount,
    hasChanges: added.length + removed.length + changed.length > 0,
  };
}

/** Tracks which profile entry IDs and value hashes a feature relies on. */
export function collectUsedProfileEntries(record, profile) {
  if (!record || !profile) return { used: {}, items: [] };
  const map = keyedMap(profile);
  const used = {};
  const items = [];
  const addKey = (entryKey) => {
    const item = map.get(entryKey);
    if (!item || used[entryKey]) return;
    used[entryKey] = entryValueHash(item.value);
    items.push({ entryKey, section: item.section, id: item.id, label: item.label, evidence: item.evidence });
  };

  for (const s of profile.stack ?? []) addKey(`stack:${s.id}`);
  if (profile.designSystem && profile.designSystem.name !== 'unknown') addKey('designSystem:main');
  if (profile.navigation && profile.navigation.pattern !== 'unknown') addKey('navigation:main');

  // Catalog entries used by layout parts or slice 1 wireframes.
  const usedNodes = new Set();
  const usedBuiltWith = new Set();
  for (const part of record.stage?.layout?.parts ?? []) {
    if (part.node) usedNodes.add(part.node);
    if (part.built_with) usedBuiltWith.add(part.built_with);
  }
  if (!record.stage?.layout) {
    try {
      const slice1 = scenarios(record, 1);
      const decisions = allDecisions(record);
      for (const s of slice1) {
        const d = decisions.find((x) => x.id === s.id);
        const opt = d?.options?.find((o) => o.id === s.option);
        if (opt?.wire) {
          for (const n of wireNodes(opt.wire)) if (n.t) usedNodes.add(n.t);
          for (const p of wireParts(opt.wire)) if (p.node) usedNodes.add(p.node);
        }
      }
    } catch {
      // Incomplete record: skip wire inspection
    }
  }
  for (const entry of profile.catalog ?? []) {
    if (usedNodes.has(entry.node) || usedNodes.has(entry.id) || usedBuiltWith.has(entry.built_with) || usedBuiltWith.has(entry.name)) {
      addKey(`catalog:${entry.id}`);
    }
  }

  // Conventions referenced by settled lines or ground conventions.
  const settledSources = [
    ...(record.stage?.research?.settled ?? []),
    ...(record.stage?.decisions?.settled ?? []),
  ].map((s) => `${s.id} ${s.source ?? ''} ${s.text ?? ''}`).join(' ').toLowerCase();
  for (const c of profile.conventions ?? []) {
    if (settledSources.includes(c.id.toLowerCase()) || (record.stage?.ground?.conventions ?? []).some((g) => g.id === c.id)) {
      addKey(`convention:${c.id}`);
    }
  }

  return { used, items };
}

/** Builds a compact `record.profileRef` pinned to `profile`. */
export function profileRefFor(profile, used = {}) {
  if (!profile) return null;
  return {
    v: PROFILE_SCHEMA_VERSION,
    digest: profile.digest,
    capturedAt: new Date().toISOString(),
    route: profile.route,
    footingLine: profileFootingLine(profile),
    used: { ...used },
  };
}

/**
 * Flags ONLY features that actually reference changed or removed entries in `diff`.
 * Released specs keep their exact pinned evidence; editable drafts can adopt after review.
 */
export function computeProfileImpact(diff, features = [], currentProfile = null) {
  if (!diff) return [];
  const touched = new Map();
  for (const item of [...(diff.changed ?? []), ...(diff.removed ?? [])]) {
    touched.set(item.entryKey, item);
  }
  if (!touched.size) return [];

  const affected = [];
  for (const feat of features) {
    const record = feat?.record ?? feat;
    if (!record?.id) continue;
    const snap = handoffSnapshot(record);
    const ref = snap?.profile ?? record.profileRef ?? null;
    const usedKeys = new Set(Object.keys(ref?.used ?? {}));

    // Also inspect legacy layout parts / ground catalog for features without explicit `used` map yet.
    if (!usedKeys.size && record.stage) {
      for (const p of record.stage.layout?.parts ?? []) {
        if (p.node) usedKeys.add(`catalog:${p.node}`);
      }
      for (const c of record.stage.ground?.conventions ?? []) {
        if (c.id) usedKeys.add(`convention:${c.id}`);
      }
    }

    const matched = [];
    for (const [entryKey, change] of touched) {
      const shortId = entryKey.split(':')[1];
      const hit = usedKeys.has(entryKey)
        || (change.section === 'catalog' && (
          usedKeys.has(`catalog:${shortId}`)
          || (record.stage?.layout?.parts ?? []).some((p) => p.node === shortId || p.built_with === change.label || p.built_with === change.before)
        ));
      if (hit) matched.push(change);
    }
    if (!matched.length) continue;

    const released = Boolean(record.handoff);
    const pinnedDigest = ref?.digest ?? null;
    affected.push({
      featureId: record.id,
      title: record.title || record.id,
      released,
      pinnedDigest,
      canAdopt: !released && Boolean(currentProfile?.digest) && pinnedDigest !== currentProfile?.digest,
      status: released
        ? `Released spec remains pinned to ${pinnedDigest ? pinnedDigest.slice(0, 8) : 'its original evidence'}.`
        : 'Draft can adopt the updated profile after review.',
      entries: matched.map((m) => ({
        entryKey: m.entryKey,
        section: m.section,
        id: m.id,
        label: m.label,
        before: m.before,
        after: m.after,
        source: m.afterEvidence ? formatEvidence(m.afterEvidence) : 'Removed',
      })),
    });
  }
  return affected;
}

/** Applies one correction to a profile, turning the entry into a stated line with prior source and reason. */
export function applyProfileCorrection(profile, { section, id, patch = {}, by, date = new Date().toISOString(), reason }) {
  if (!profile) throw new Error('No profile exists to correct.');
  if (!isNonEmpty(by)) throw new Error('A named person is required for a correction.');
  if (!isNonEmpty(reason)) throw new Error('A reason is required for a correction.');
  const next = structuredClone(profile);
  const day = dayOf(date);
  const makeStated = (prior) => ({
    kind: 'stated',
    by: by.trim(),
    date: day,
    reason: reason.trim(),
    ...(prior ? { priorSource: formatEvidence(prior) } : {}),
  });

  if (section === 'stack') {
    const idx = next.stack.findIndex((s) => s.id === id);
    if (idx === -1) {
      next.stack.push({
        id: slugId(id || patch.key, 'stack-item'),
        key: patch.key || id,
        value: patch.value || 'unknown',
        category: STACK_CATEGORIES.includes(patch.category) ? patch.category : 'other',
        evidence: makeStated(null),
      });
    } else {
      const prior = next.stack[idx].evidence;
      next.stack[idx] = { ...next.stack[idx], ...patch, id: next.stack[idx].id, evidence: makeStated(prior) };
    }
  } else if (section === 'designSystem') {
    const prior = next.designSystem?.evidence;
    next.designSystem = { ...next.designSystem, ...patch, evidence: makeStated(prior) };
  } else if (section === 'navigation') {
    const prior = next.navigation?.evidence;
    next.navigation = { ...next.navigation, ...patch, evidence: makeStated(prior) };
  } else if (section === 'conventions') {
    const idx = next.conventions.findIndex((c) => c.id === id);
    if (idx === -1) {
      next.conventions.push({
        id: slugId(id || patch.text, 'convention'),
        text: patch.text || '',
        evidence: makeStated(null),
      });
    } else {
      const prior = next.conventions[idx].evidence;
      next.conventions[idx] = { ...next.conventions[idx], ...patch, id: next.conventions[idx].id, evidence: makeStated(prior) };
    }
  } else if (section === 'riskAreas') {
    const idx = next.riskAreas.findIndex((r) => r.id === id);
    if (idx === -1) {
      next.riskAreas.push({
        id: slugId(id || patch.area, 'risk'),
        area: patch.area || id,
        owner: patch.owner || 'unknown',
        evidence: makeStated(null),
      });
    } else {
      const prior = next.riskAreas[idx].evidence;
      next.riskAreas[idx] = { ...next.riskAreas[idx], ...patch, id: next.riskAreas[idx].id, evidence: makeStated(prior) };
    }
  } else if (section === 'catalog') {
    const idx = next.catalog.findIndex((c) => c.id === id || c.node === id);
    if (idx === -1) {
      next.catalog.push(normalizeCatalogEntry({ id, node: patch.node || id, ...patch, evidence: makeStated(null) }, date));
    } else {
      const prior = next.catalog[idx].evidence;
      next.catalog[idx] = normalizeCatalogEntry({ ...next.catalog[idx], ...patch, id: next.catalog[idx].id, evidence: makeStated(prior) }, date);
    }
  } else {
    throw new Error(`Unknown profile section "${section}".`);
  }

  return normalizeProfile({
    ...next,
    route: 'correction',
    date,
    author: by.trim(),
    reason: reason.trim(),
    parentDigest: profile.digest,
  });
}

/** Publishes a new revision restoring a prior profile revision's content. */
export function buildUndoProfile(currentProfile, targetProfile, { by, date = new Date().toISOString(), reason } = {}) {
  if (!targetProfile) throw new Error('Target revision to restore is required.');
  return normalizeProfile({
    ...structuredClone(targetProfile),
    route: 'undo',
    date,
    author: by || 'Owner',
    reason: reason || `Restored revision ${String(targetProfile.digest ?? '').slice(0, 8)}`,
    parentDigest: currentProfile?.digest ?? null,
  });
}

// ---------- handover freshness ----------

export function handoverAgeDays(profile, now = new Date()) {
  if (!profile) return null;
  const imported = profile.route === 'import' || Boolean(profile.sourceMeta?.imported);
  if (!imported) return null;
  const stamp = Date.parse(profile.sourceMeta?.scannedAt || profile.date);
  if (Number.isNaN(stamp)) return null;
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  return Math.max(0, Math.floor((nowMs - stamp) / (24 * 60 * 60 * 1000)));
}

export function isHandoverOverdue(profile, { now = new Date(), maxAgeDays = DEFAULT_HANDOVER_MAX_AGE_DAYS } = {}) {
  const age = handoverAgeDays(profile, now);
  if (age === null) return { overdue: false, ageDays: null, maxAgeDays };
  return { overdue: age >= maxAgeDays, ageDays: age, maxAgeDays };
}

// ---------- AGENTS.md interface section export ----------

export function renderAgentsInterfaceSection(profile) {
  if (!profile) return '';
  const topCatalog = (profile.catalog ?? [])
    .filter((c) => c.evidence?.kind !== 'assumed' || c.kind !== 'sdk')
    .slice(0, 12);
  const shownCatalog = topCatalog.length ? topCatalog : (profile.catalog ?? []).slice(0, 8);
  const lines = [
    '## Interface profile (from Playout)',
    '',
    profileFootingLine(profile),
    '',
    `- Profile revision: \`${profile.digest}\` (MCP resource: \`playout://profile/${profile.digest}\`)`,
    ...profile.stack.map((s) => `- ${s.key}: ${s.value} (${formatEvidence(s.evidence)})`),
    ...(profile.designSystem?.name && profile.designSystem.name !== 'unknown'
      ? [`- Design system: ${profile.designSystem.name}${profile.designSystem.package !== 'unknown' ? ` (${profile.designSystem.package})` : ''}`]
      : []),
    ...(profile.navigation?.pattern && profile.navigation.pattern !== 'unknown'
      ? [`- Navigation: ${profile.navigation.pattern}${profile.navigation.places.length ? ` (${profile.navigation.places.join(', ')})` : ''}`]
      : []),
    '',
    ...(shownCatalog.length ? [
      '### Key components',
      '',
      ...shownCatalog.map((c) => `- **${c.name}** (\`${c.node}\`): ${c.built_with} (${formatEvidence(c.evidence)})`),
      '',
    ] : []),
    ...(profile.conventions?.length ? [
      '### Interface conventions',
      '',
      ...profile.conventions.map((c) => `- ${c.text} (${formatEvidence(c.evidence)})`),
      '',
    ] : []),
    ...(profile.riskAreas?.length ? [
      '### Sign-off areas',
      '',
      ...profile.riskAreas.map((r) => `- ${r.area}${r.owner !== 'unknown' ? ` (owner: ${r.owner})` : ''}`),
      '',
    ] : []),
  ];
  return `${lines.join('\n').trim()}\n`;
}

// ---------- core ready check & render extensions ----------

/**
 * Ready check extension for `registerReadyCheck('profile', profileReadyCheck)`.
 * Note: A disclosed component assumption alone passes footing. Only a pending profile correction
 * submitted by a visitor holds release until owner engineering applies it.
 */
export function profileReadyCheck(record, project = {}, opts = {}) {
  const lines = [];
  const pending = record?.profilePendingCorrection;
  if (pending && pending.status === 'pending') {
    lines.push({
      id: 'profile-correction',
      label: 'Waiting for profile correction',
      pass: false,
      detail: `${pending.by} proposed a profile correction on acceptance. Owner engineering must apply proposal ${pending.proposalId} before release.`,
    });
  }
  const ref = profileReference(record, project, opts);
  if (ref && !record?.stage?.ground) {
    const count = assumptions(record).length;
    lines.push({
      id: 'profile-footing',
      label: 'Profile footing stated',
      pass: true,
      detail: `${ref.footingLine || `Profile ${String(ref.digest).slice(0, 8)}`}${count ? ` (${count} disclosed)` : ''}`,
    });
  }
  return lines;
}

/**
 * Render extension for `registerRenderExtension('profile', profileRenderExtension)`.
 * Uses `handoffSnapshot(record).profile` on handed-off slices so old releases stay reproducible
 * and never attach today's live profile.
 */
export const profileRenderExtension = {
  specBlocks(record, project, _c, opts = {}) {
    const ref = profileReference(record, project, opts);
    const pending = record?.profilePendingCorrection?.status === 'pending' ? record.profilePendingCorrection : null;
    const blocks = [];
    if (ref?.digest) {
      blocks.push(`Profile revision · \`${ref.digest}\` (${routeLabel(ref.route)})`);
    }
    if (pending) {
      blocks.push(`Waiting for profile correction · Proposed by ${pending.by} (${pending.proposalId}).`);
    }
    return blocks;
  },
  orderSections(record, project, _item, _c, opts = {}) {
    // A lean order does not hand the agent the whole stack: what it needs is in the repository.
    if (opts.lean) return [];
    const ref = profileReference(record, project, opts);
    if (!ref?.digest) return [];
    return [
      '## Project profile',
      '',
      `- Revision: \`${ref.digest}\` (${routeLabel(ref.route)})`,
      `- MCP resource: \`playout://profile/${ref.digest}\``,
      '',
    ];
  },
  backlogFields(record, project, _backlog, _c, opts = {}) {
    const ref = profileReference(record, project, opts);
    const out = {};
    if (ref?.digest) {
      out.profile = {
        digest: ref.digest,
        route: ref.route ?? null,
        footing: ref.footingLine ?? null,
        used: ref.used ?? {},
      };
    }
    if (record?.profilePendingCorrection?.status === 'pending') {
      out.waiting_for_profile_correction = {
        proposal_id: record.profilePendingCorrection.proposalId,
        by: record.profilePendingCorrection.by,
        at: record.profilePendingCorrection.at,
      };
    }
    return out;
  },
  briefSections(record, project, _c, opts = {}) {
    const ref = profileReference(record, project, opts);
    if (!ref?.digest) return [];
    return [
      '## Project profile',
      '',
      `- Pinned revision: \`${ref.digest}\` (${routeLabel(ref.route)})`,
      `- Read over MCP: \`playout://profile/${ref.digest}\` and \`playout://profile/${ref.digest}/catalog\``,
      '',
    ];
  },
};
