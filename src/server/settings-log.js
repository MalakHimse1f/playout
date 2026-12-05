// One pending transaction per project. The server's synchronous writes serialize commits and recovery.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual as equal } from 'node:util';
import { TEMPLATE_PATH } from '../core/validate.js';
import { formatSize } from '../core/record.js';
import { prepareKitChange } from './component-kits.js';
import { NO_BASE_MESSAGE, STALE_MESSAGE, assertRecordRevision, recordJson, assertWritten, dotRelativeSafe, readJson, readText, recoveryFiles, withProjectLock, writeFileAtomic, writeJson } from './store.js';
import { isCredentialKey, localChecks, localFolders, localText, localTools, sanitizer, splitFolders, writeLocalFolders } from './migrate.js';

const SETTINGS = 'playout.json';
const FILES = [SETTINGS, 'PROJECT.md', 'AGENTS.md'];
const ledger = 'settings-log.jsonl';
const pending = '.settings-transaction.json';
const target = (dir, file) => path.join(dir, '.playout', file);
const staging = (dir) => recoveryFiles(dir, pending)[1];
const hash = (text) => text === null ? null : createHash('sha256').update(text).digest('hex');
const json = (value) => JSON.stringify(value, null, 2) + '\n';
const fail = (status, message, fields) => { throw Object.assign(new Error(message), { name: 'SettingsHistoryError', status }, fields ? { fields } : {}); };
const own = (value, key) => Object.hasOwn(value ?? {}, key);
const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
const PRIVATE = 'Private value changed';
const secretKey = /^(?:.*[_-])?(?:access[_-]?key|api[_-]?key|password|passwd|token|secret|credentials?|private[_-]?key|authorization|cookie)(?:[_-].*)?$/i;
const camelSecret = /(?:AccessKey|ApiKey|PrivateKey|Token|Password|Secret|Credentials?)$/;
const privateKey = (key) => secretKey.test(key) || camelSecret.test(key) || secretText.test(key);
const secretText = /(?:[\w-]*(?:access[_-]?key|api[_-]?key|password|passwd|token|secret|credentials?|private[_-]?key|authorization|cookie)\s*["']?\s*(?:[=:]|%3d)|[?&](?:key|signature|sig|code|x-amz-signature)(?:=|%3d)|Bearer\s+\S+|-----BEGIN [^-]*PRIVATE KEY-----|https?:\/\/[^/\s@]+@|\b(?:sk-[\w-]{16,}|gh[pousr]_[\w]{16,}|github_pat_[\w_]{16,}))/i;
const clean = (value) => Array.isArray(value) ? value.map(clean) : object(value)
  ? Object.fromEntries(Object.entries(value).filter(([key]) => !privateKey(key)).map(([key, item]) => [key, clean(item)]))
  : typeof value === 'string' && secretText.test(value) ? PRIVATE : value;
export const safeEvidence = (value) => object(value) ? clean(value) : undefined;
function containsPrivate(value) {
  if (Array.isArray(value)) return value.some(containsPrivate);
  if (object(value)) return Object.entries(value).some(([key, item]) => privateKey(key) || containsPrivate(item));
  return typeof value === 'string' && secretText.test(value);
}

export const settingsValue = (text) => {
  const value = JSON.parse(text);
  delete value.templateText;
  return value;
};
export const allowanceValue = (settings) => {
  const scale = settings.playbook?.scale;
  return {
    ...settings.allowance,
    unit: settings.unit ?? 'days',
    ...(scale?.id ? { scaleId: scale.id, scaleRev: String(scale.rev ?? '1') } : {}),
  };
};
const terms = (settings) => {
  const { n, unit, basis, route, default: preset } = allowanceValue(settings);
  return [n, unit, basis, route, preset === true, settings.playbook?.scale ?? null];
};
export const allowanceChanged = (before, after) => !equal(terms(before), terms(after));

export function allowanceProblem(before, after) {
  const unit = after.unit ?? 'days';
  if (!allowanceChanged(before, after)) return null;
  const { n, basis, default: preset } = allowanceValue(after);
  if (!Number.isFinite(n) || n <= 0) return 'the allowance must be a positive number';
  if (typeof unit !== 'string' || !unit.trim()) return 'the allowance needs a unit';
  const said = typeof basis === 'string' ? basis.trim() : '';
  if (!said || said === String(before.allowance?.basis ?? '').trim() || said.startsWith('The default.')) return 'the allowance changed, so it needs a new basis. Say in "allowance.basis" what the new number rests on';
  return preset === true ? 'the allowance changed, so it is no longer the default. Remove "default" from "allowance"' : null;
}

function stamp(before, after, who) {
  if (!allowanceChanged(before, after)) {
    if (own(before, 'allowance')) after.allowance = before.allowance;
    else delete after.allowance;
    return;
  }
  if (!who || !['engineering', 'lead'].includes(who.seat)) fail(403, 'Only the local engineering or lead seat can change allowance terms.');
  const problem = allowanceProblem(before, after);
  if (problem) fail(400, `playout.json was not saved: ${problem}.`);
  after.allowance = { ...after.allowance, by: who.by, on: who.at.slice(0, 10) };
  delete after.allowance.default;
}

const escapeKey = (key) => key.replaceAll('~', '~0').replaceAll('/', '~1');
const keysOf = (pointer) => pointer.slice(1).split('/').map((key) => key.replaceAll('~1', '/').replaceAll('~0', '~'));
const sides = (before, after) => ({ ...(before === undefined ? {} : { before }), ...(after === undefined ? {} : { after }) });
const privateChange = (file, pointer) => ({ file, path: pointer, private: true });

function jsonChanges(before, after, pointer) {
  if (equal(before, after)) return [];
  if (object(before) && object(after)) {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((key) => {
      const from = own(before, key) ? before[key] : undefined;
      const to = own(after, key) ? after[key] : undefined;
      if (equal(from, to)) return [];
      if (privateKey(key)) return [privateChange(SETTINGS, pointer + '/private')];
      return jsonChanges(from, to, pointer + '/' + escapeKey(key));
    });
  }
  return [containsPrivate(before) || containsPrivate(after) ? privateChange(SETTINGS, pointer) : { file: SETTINGS, path: pointer, ...sides(before, after) }];
}

function configChanges(before, after) {
  const { allowance: a, unit: u, ...old } = before;
  const { allowance: b, unit: v, ...next } = after;
  const changes = jsonChanges(old, next, '');
  const from = allowanceValue(before), to = allowanceValue(after);
  if (!equal(from, to)) {
    if (containsPrivate(from) || containsPrivate(to)) {
      // Limit, unit and attribution remain useful even if the basis cannot be shown or reversed.
      changes.unshift({ ...privateChange(SETTINGS, '/allowance'), before: clean(from), after: clean(to) });
    } else changes.unshift({ file: SETTINGS, path: '/allowance', before: from, after: to });
  }
  return changes;
}

function textChange(file, before, after) {
  if (before === after) return [];
  const a = before?.match(/[^\n]*\n|[^\n]+$/g) ?? [], b = after?.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let first = 0, last = 0;
  while (first < Math.min(a.length, b.length) && a[first] === b[first]) first++;
  while (last < Math.min(a.length, b.length) - first && a[a.length - 1 - last] === b[b.length - 1 - last]) last++;
  const start = Math.max(first - 2, 0), end = Math.max(last - 2, 0);
  const from = a.slice(start, a.length - end).join(''), to = b.slice(start, b.length - end).join('');
  // PEM bodies and credentials can span the edited lines and their context.
  if (containsPrivate(before) || containsPrivate(after)) return [privateChange(file, '')];
  return [{ file, path: '', line: start + 1, ...sides(before === null ? undefined : from, after === null ? undefined : to) }];
}

function journal(dir) {
  // `bytes`: the file as it is, a byte order mark included (null when there is none), what a rewrite of it is made from.
  let bytes = null;
  try { bytes = fs.readFileSync(target(dir, ledger), 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const raw = bytes?.replace(/^\uFEFF/, '') ?? '';
  // A line cut off by a crash, or edited by hand into something else, is kept in the file and skipped here.
  const events = raw.split('\n').filter((line) => line.trim()).flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } });
  return { raw, events, bytes };
}

function append(dir, event, state = journal(dir)) {
  if (!state.events.some((item) => item.id === event.id)) {
    writeFileAtomic(target(dir, ledger), state.raw + (state.raw && !state.raw.endsWith('\n') ? '\n' : '') + JSON.stringify(event) + '\n');
  }
}

export function kitDecisions(dir) {
  recoverSettings(dir);
  return journal(dir).events.filter((event) => ['kit-approve', 'kit-changes'].includes(event.op)).map(receipt);
}

export function appendKitDecision(dir, decision) {
  return withProjectLock(dir, () => appendKitDecisionLocked(dir, decision));
}

function appendKitDecisionLocked(dir, { op, kit, digest, who, note }) {
  observed(dir);
  const event = {
    id: randomUUID(), op, kit, digest, at: who.at, by: clean(who.by), seat: who.seat, via: 'kit',
    ...(note ? { note: clean(note) } : {}), changes: [], snapshot: { fingerprints: {}, configChanges: [] },
  };
  append(dir, event);
  return receipt(event);
}

/** Replays an unfinished settings transaction: one left in `.playout/` by an older Playout, then the current one. */
export function recoverSettings(dir, afterFiles) {
  const found = recoveryFiles(dir, pending).filter((file) => fs.existsSync(file));
  if (found.length) withProjectLock(dir, () => found.forEach((staged) => recoverOne(dir, staged, afterFiles)));
}

function recoverOne(dir, staged, afterFiles) {
  const txn = readJson(staged, null);
  if (!txn) return; // another process finished it first
  // A staged save can arrive with a cloned repository: one naming a file outside `.playout/` is dropped, never replayed.
  try {
    for (const [file, text] of txn.files) {
      if (typeof file !== 'string' || (text !== null && typeof text !== 'string')) throw new Error('not a file');
      dotRelativeSafe(dir, file);
    }
  } catch {
    fs.rmSync(staged, { force: true });
    return;
  }
  const state = txn.event ? journal(dir) : null;
  if (!state?.events.some((event) => event.id === txn.event.id)) {
    const done = [];
    try {
      for (const [file, text] of txn.files) {
        const dest = target(dir, file);
        done.push({ dest, text, old: fs.existsSync(dest) ? fs.readFileSync(dest) : null });
        if (text === null) fs.rmSync(dest, { force: true });
        else writeFileAtomic(dest, text);
      }
      afterFiles?.();
      // A transaction that rewrites the log itself (the version 2 move) appends to the log as it now is.
      if (txn.event) append(dir, txn.event, txn.files.some(([file]) => file === ledger) ? undefined : state);
    } catch (error) {
      // Another writer wrote right after a rename (of a file or of the history): the save is refused, the newer file
      // stays, and the refused draft stays a draft in the client. What this save already wrote, and still holds its
      // bytes, goes back. The staged save is dropped first, so no later read writes it, even if putting back fails.
      if (error.fields?.reason !== 'changed-while-saving') throw error;
      fs.rmSync(staged, { force: true });
      for (const { dest, text, old } of done.reverse()) {
        const now = fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : null;
        if (now !== text) continue;
        if (old === null) fs.rmSync(dest, { force: true });
        else writeFileAtomic(dest, old);
      }
      throw error;
    }
  }
  fs.rmSync(staged);
}

/**
 * The settings history as the version 2 move (server/migrate.js) leaves it: { file, before, text }, the log with folder
 * paths made portable and the move's event added. migrate.js writes it together with every other file of the move.
 * The event holds a full snapshot, so what the log tracks is the file as it is now and no outside change is seen.
 * Not shown as a save and not restorable.
 */
export function migrationLedger(dir, { settings, rewrite, changes, at }) {
  // What changed outside since the last save is logged before the move, in the same write as the move.
  const state = observed(dir, false, true, { dry: true });
  const files = new Map(state.files);
  files.set(SETTINGS, settings.replace(/^\uFEFF/, ''));
  const event = {
    id: randomUUID(), at, by: 'Playout', seat: 'system', via: 'migrate',
    changes: [{ file: SETTINGS, path: '/v', before: 1, after: 2 }, ...changes], snapshot: snapshot(files, new Map([...state.rawFiles, [SETTINGS, settings]])),
  };
  const rewritten = rewrite(state.raw);
  return { file: target(dir, ledger), before: state.bytes, text: `${rewritten}${rewritten && !rewritten.endsWith('\n') ? '\n' : ''}${JSON.stringify(event)}\n` };
}

/** A kit trial's record and log line, in one recoverable write; `base` is the revision the record was read at. */
export function commitKitTrial(dir, record, entry, { base } = {}) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(record.id)) fail(400, 'A valid feature ID is required.');
  withProjectLock(dir, () => commitKitTrialLocked(dir, record, entry, base));
}

function commitKitTrialLocked(dir, given, logEntry, base) {
  const clean = sanitizer(dir);
  const record = clean(given);
  const entry = clean(logEntry);
  recoverSettings(dir);
  if (base !== undefined) assertRecordRevision(dir, record.id, base);
  const recordFile = `features/${record.id}/record.json`;
  const logFile = `features/${record.id}/log.jsonl`;
  const log = readText(target(dir, logFile)) ?? '';
  writeJson(staging(dir), { files: [[recordFile, recordJson(record)], [logFile, log + JSON.stringify(entry) + '\n']] });
  recoverSettings(dir);
}

const readFiles = (dir) => {
  const folder = target(dir, 'templates');
  const templates = fs.existsSync(folder) ? fs.readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile()).map((entry) => `templates/${entry.name}`).filter((name) => TEMPLATE_PATH.test(name)).sort() : [];
  return new Map([...FILES, ...templates].map((file) => [file, readText(target(dir, file))]));
};

/** The same files as they are on disk, a byte order mark included: what a revision is the hash of (section 6). */
const rawFiles = (dir, files) => new Map([...files.keys()].map((file) => {
  try { return [file, fs.readFileSync(target(dir, file), 'utf8')]; } catch (error) { if (error.code === 'ENOENT') return [file, null]; throw error; }
}));

/** `text` with the byte order mark the file has now, so a save never removes it. */
const keepMark = (now, text) => (now?.startsWith('\uFEFF') && text !== null && !text.startsWith('\uFEFF') ? `\uFEFF${text}` : text);

function privateParts(value) {
  if (object(value) || Array.isArray(value)) {
    return Object.entries(value).flatMap(([key, item]) => {
      if (privateKey(key)) return [[key, item]];
      const parts = privateParts(item);
      return parts.length ? [[key, parts]] : [];
    });
  }
  return containsPrivate(value) ? [value] : [];
}

function snapshot(files, raw = files) {
  const config = settingsValue(files.get(SETTINGS));
  const parts = privateParts(config);
  return {
    fingerprints: Object.fromEntries([...files].map(([file, text]) => [file, hash(raw.has(file) ? raw.get(file) : text)])),
    config: clean(config),
    privateHash: parts.length ? hash(JSON.stringify(parts)) : null,
  };
}

const changedFiles = (before, after) => [...new Set([...Object.keys(before), ...Object.keys(after)])]
  .filter((file) => (before[file] ?? null) !== (after[file] ?? null));

function tracking(before, after) {
  return {
    fingerprints: Object.fromEntries(changedFiles(before.fingerprints, after.fingerprints).map((file) => [file, after.fingerprints[file] ?? null])),
    configChanges: jsonChanges(before.config, after.config, '').map(({ path, after: value }) => ({ path, ...sides(undefined, value) })),
    ...(before.privateHash !== after.privateHash ? { privateHash: after.privateHash } : {}),
  };
}

function tracked(events) {
  const result = { config: {}, fingerprints: {}, privateHash: null };
  for (const { snapshot } of events) {
    Object.assign(result.fingerprints, snapshot.fingerprints);
    if (own(snapshot, 'privateHash')) result.privateHash = snapshot.privateHash;
    if (snapshot.config) result.config = structuredClone(snapshot.config);
    for (const change of snapshot.configChanges ?? []) {
      const [parent, leaf] = field(result.config, change.path);
      setField(parent, leaf, change.after);
    }
  }
  return result;
}

/**
 * The settings history as it is now, with any change made outside since the last save logged first. Logging is a
 * write: it happens inside the project's lock, after looking again, so two processes log one outside change once.
 */
function observed(dir, created = false, locked = false, { dry = false } = {}) {
  recoverSettings(dir);
  const state = journal(dir);
  const files = readFiles(dir);
  const raw = rawFiles(dir, files);
  const current = snapshot(files, raw);
  const last = state.events.at(-1);
  const was = last && tracked(state.events);
  const at = new Date().toISOString();
  let event;
  if (!last) {
    event = {
      id: randomUUID(), at, by: created ? 'Playout' : 'Unknown', seat: created ? 'system' : 'unknown', via: created ? 'default' : 'observed',
      changes: [{ file: SETTINGS, path: '/allowance', after: allowanceValue(current.config), ...(created ? { evidence: { preset: 'Starting default', proposed: current.config.allowance?.n } } : {}) }],
    };
  } else {
    const touched = changedFiles(was.fingerprints, current.fingerprints);
    const changes = configChanges(was.config, current.config);
    for (const file of touched.filter((file) => file !== SETTINGS)) changes.push({ file, path: '', unavailable: true });
    if (was.privateHash !== current.privateHash) changes.push(privateChange(SETTINGS, '/private'));
    // playout.json's bytes changed with no setting changed (a blank line, a reordered key): still a newer file, so a
    // draft read before it is stale. Logged as an outside change of the file.
    if (touched.includes(SETTINGS) && !changes.length) changes.push({ file: SETTINGS, path: '', unavailable: true });
    const limit = changes.find((change) => change.path === '/allowance');
    if (limit && (limit.before.n !== limit.after.n || limit.before.unit !== limit.after.unit)) {
      if (limit.before.basis === limit.after.basis) delete limit.after.basis;
      if (limit.before.by === limit.after.by && limit.before.on === limit.after.on) {
        delete limit.after.by;
        delete limit.after.on;
      }
      if (limit.before.default === limit.after.default) delete limit.after.default;
    }
    if (changes.length) event = { id: randomUUID(), at, by: 'Unknown', seat: 'unknown', via: 'external', changes };
  }
  if (event) {
    if (!locked && !dry) return withProjectLock(dir, () => observed(dir, created, true));
    event.snapshot = was ? tracking(was, current) : current;
    // dry: the event goes into the text returned, for a caller that writes the log itself (the version 2 move).
    if (dry) state.raw = `${state.raw}${state.raw && !state.raw.endsWith('\n') ? '\n' : ''}${JSON.stringify(event)}\n`;
    else append(dir, event, state);
    state.events.push(event);
  }
  return { files, rawFiles: raw, events: state.events, revision: state.events.at(-1).id, current, raw: state.raw, bytes: state.bytes };
}

export const settingsRevision = (dir, created) => observed(dir, created).revision;

/**
 * A settings save as it was read. `base` is the revision the draft was based on: for one file (`file`), the SHA-256
 * of that file's bytes as every read returns it (section 6), or the settings revision. `required`: a route a client
 * writes through, where a draft with no base could write over an outside edit, so none is taken.
 */
export function prepareSettingsWrite(dir, { base, requestId, file, required = false } = {}) {
  const state = observed(dir);
  if (requestId !== undefined && (typeof requestId !== 'string' || !/^[\w-]{1,120}$/.test(requestId))) fail(400, 'Give the save a valid request ID.');
  const duplicate = requestId && state.events.find((event) => event.requestId === requestId);
  if (duplicate) return { ...state, requestId, duplicate };
  if (required && base === undefined) fail(400, NO_BASE_MESSAGE, { reason: 'no-base' });
  if (file && typeof base === 'string' && SHA256.test(base)) {
    const fileBase = [file, base];
    staleFile(state, fileBase);
    return { ...state, requestId, duplicate, fileBase };
  }
  if (base !== undefined && base !== state.revision) fail(409, STALE_MESSAGE, { reason: 'stale' });
  return { ...state, requestId, duplicate };
}

const SHA256 = /^[0-9a-f]{64}$/;

/** Refuses when the file is no longer the revision (SHA-256 of its bytes) the draft was based on. */
function staleFile(state, [file, base]) {
  const raw = state.rawFiles.get(file) ?? null;
  if (hash(raw) !== base) fail(409, STALE_MESSAGE, { reason: 'stale', current: { file, text: state.files.get(file) ?? null, revision: hash(raw) } });
}

export function commitSettings(dir, state, files, options = {}) {
  return withProjectLock(dir, () => commitSettingsLocked(dir, state, files, options));
}

/** The dotted name of the first key in `value` that names a credential, or null. */
function credentialIn(value, at = '') {
  if (!object(value) && !Array.isArray(value)) return null;
  for (const [key, item] of Object.entries(value)) {
    const name = Array.isArray(value) ? `${at}[${key}]` : at ? `${at}.${key}` : key;
    if (!Array.isArray(value) && isCredentialKey(key)) return name;
    const inner = credentialIn(item, name);
    if (inner) return inner;
  }
  return null;
}

function commitSettingsLocked(dir, state, files, { who, via, proposedBy, why, evidence, reviewOf, afterFiles } = {}) {
  if (state.duplicate) return receipt(state.duplicate);
  // The draft was read at state.revision: if the settings changed since (another save, an edit outside Playout),
  // nothing is written and the draft goes back with the refusal. Looked at here, inside the lock, right before writing.
  const now = observed(dir);
  if (now.revision !== state.revision) fail(409, STALE_MESSAGE, { reason: 'stale', draft: Object.fromEntries(files), current: { revision: now.revision, files: Object.fromEntries(now.files) } });
  if (state.fileBase) staleFile(now, state.fileBase);
  const proof = safeEvidence(evidence);
  const changes = [];
  const actual = new Map();
  let pins = [];
  let localChange = null;
  for (const [file, next] of files) {
    if (!FILES.includes(file) && !TEMPLATE_PATH.test(file)) fail(400, 'Only project settings and templates can be written.');
    const previous = state.files.get(file) ?? null;
    let text = next;
    let delta;
    if (file === SETTINGS) {
      const before = settingsValue(previous);
      // Full paths come in from the app; playout.json keeps portable ones and local.json this Mac's (section 9).
      const split = splitFolders(path.resolve(dir), settingsValue(next));
      const after = split.settings;
      const credential = credentialIn(after);
      if (credential) fail(400, `Nothing was saved: "${credential}" looks like a credential, and playout.json is shared through the repository.`, { reason: 'credential', draft: Object.fromEntries(files) });
      if (JSON.stringify(split.local) !== JSON.stringify(localFolders(path.resolve(dir)))
        || JSON.stringify(split.localChecks) !== JSON.stringify(localChecks(path.resolve(dir)))
        || JSON.stringify(split.localTools) !== JSON.stringify(localTools(path.resolve(dir)))) localChange = split;
      stamp(before, after, who);
      pins = prepareKitChange(dir, before, after, state.events);
      delta = configChanges(before, after);
      text = json(after);
    } else delta = textChange(file, previous, next);
    if (!delta.length) continue;
    text = keepMark(now.rawFiles.get(file), text);
    changes.push(...delta.map((change) => {
      const reason = clean(why?.[file]);
      return { ...change, ...(reason ? { why: reason } : {}), ...(change.path === '/allowance' && proof ? { evidence: proof } : {}) };
    }));
    actual.set(file, text);
  }
  // Only this Mac's folders or checks changed: there is no shared save to refuse, so local.json is written alone.
  if (!changes.length) {
    if (localChange) writeLocalFolders(path.resolve(dir), localChange.local, localChange.localChecks, localChange.localTools);
    return null;
  }
  // Otherwise local.json is one more file of the save's transaction: a refused save puts it back with the rest, and
  // one cut short is replayed whole, so it never holds folders that playout.json does not name, or misses ones it does.
  const local = localChange ? [['local.json', localText(path.resolve(dir), localChange.local, localChange.localChecks, localChange.localTools)]] : [];
  const event = {
    id: randomUUID(), at: who.at, by: clean(who.by), seat: who.seat, via,
    ...(proposedBy ? { proposedBy: clean(proposedBy) } : {}), ...(reviewOf ? { reviewOf } : {}),
    ...(state.requestId ? { requestId: state.requestId } : {}), changes,
    snapshot: tracking(state.current, snapshot(new Map([...state.files, ...actual]), new Map([...now.rawFiles, ...actual]))),
  };
  writeJson(staging(dir), { event, files: [...pins, ...actual, ...local] });
  recoverSettings(dir, afterFiles);
  for (const [file, text] of [...pins, ...actual, ...local]) assertWritten(target(dir, file), text);
  return receipt(event);
}

const receipt = ({ snapshot: _, requestId: __, ...event }) => event;
const allowances = (events) => events.flatMap((event) => event.changes.filter((change) => change.path === '/allowance')
  .map((change) => ({ ...receipt(event), changes: [change], value: change.after })));

export function historicalAllowance(dir, at) {
  try {
    const series = allowances(journal(dir).events);
    return series.findLast((period) => period.at <= at)?.value ?? series[0]?.value;
  } catch {
    return undefined;
  }
}

function field(settings, pointer) {
  const keys = keysOf(pointer);
  const leaf = keys.pop();
  let parent = settings;
  for (const key of keys) parent = own(parent, key) ? parent[key] : undefined;
  return [parent, leaf];
}

function setField(parent, leaf, value) {
  if (value !== undefined) Object.defineProperty(parent, leaf, { value, enumerable: true, configurable: true, writable: true });
  else delete parent[leaf];
}

function reverseField(settings, change) {
  const [parent, leaf] = field(settings, change.path);
  if (!object(parent) || !equal(own(parent, leaf) ? parent[leaf] : undefined, change.after)) return false;
  setField(parent, leaf, change.before);
  return true;
}

export function inverseSettings(state, id, basis, preview) {
  const event = state.events.find((item) => item.id === id);
  if (!event || ['default', 'observed', 'external', 'migrate'].includes(event.via)) fail(404, 'That save has no available previous value.');
  if (event.changes.some((change) => change.private || change.unavailable)) fail(409, 'This save includes a value that cannot be restored.');
  const files = new Map();
  const settings = settingsValue(state.files.get(SETTINGS));
  const conflict = (change) => fail(409, `${change.file}${change.path ? ' ' + change.path : ''} changed after this save. Its previous value cannot be used.`);
  for (const change of event.changes) {
    if (change.file === SETTINGS) {
      if (change.path === '/allowance') {
        if (!equal(allowanceValue(settings), change.after)) conflict(change);
        if (!Number.isFinite(change.before?.n)) fail(409, 'The earlier allowance has no recorded limit to restore.');
        const { unit, scaleId: _sid, scaleRev: _srev, ...old } = change.before;
        settings.unit = unit;
        settings.allowance = { ...old, basis: preview ? '' : basis };
        delete settings.allowance.default;
      } else if (!reverseField(settings, change)) conflict(change);
      files.set(SETTINGS, json(settings));
    } else {
      const current = state.files.get(change.file) ?? null;
      if (!own(change, 'before') || !own(change, 'after')) {
        if (current !== (change.after ?? null)) conflict(change);
        files.set(change.file, change.before ?? null);
      } else {
        const at = current?.indexOf(change.after) ?? -1;
        if (at < 0 || (!change.after ? Boolean(current) : current.indexOf(change.after, at + 1) !== -1)) conflict(change);
        files.set(change.file, current.slice(0, at) + change.before + current.slice(at + change.after.length));
      }
    }
  }
  return { files, changes: event.changes.map(({ before, after, ...change }) => ({ ...change, ...sides(after, before) })) };
}

const DAY = 86_400_000;
const named = (event) => event.by && ['engineering', 'lead'].includes(event.seat);

function outcomes(dir, periods, events, { now = Date.now(), currentScale = null } = {}) {
  const folder = target(dir, 'features');
  const refs = [], completions = [];
  let incomplete = false;
  const periodAt = (at) => periods.findLast((period) => period.at <= at);
  const features = fs.existsSync(folder) ? fs.readdirSync(folder, { withFileTypes: true }) : [];
  for (const feature of features) {
    if (!feature.isDirectory()) continue;
    const root = path.join(folder, feature.name);
    try {
      const record = readJson(path.join(root, 'record.json'), null);
      const files = fs.readdirSync(root).filter((name) => /^log(?:[.-].+)?\.jsonl$/.test(name)).sort((a, b) => {
        if (a === 'log.jsonl') return 1;
        if (b === 'log.jsonl') return -1;
        return a.localeCompare(b);
      });
      if (!record && !files.length) continue;
      if (!files.length) { incomplete = true; continue; }
      const logs = [...new Map(files.flatMap((file) => (readText(path.join(root, file)) ?? '').split('\n').filter((line) => line.trim()))
        .map((line) => [line, JSON.parse(line)])).values()].sort((a, b) => String(a.at).localeCompare(String(b.at)));
      const id = feature.name, title = clean(record?.title ?? id);
      for (const entry of logs.filter((line) => line.op === 'exception' && named(line))) {
        periodAt(entry.at)?.grants.push({ id, title, at: entry.at, by: clean(entry.by), why: clean(entry.args?.why) });
      }
      const first = logs.findIndex((line) => line.op === 'hand-off');
      if (first < 0) { if (record?.handoff) incomplete = true; continue; }
      const hand = logs[first], version = hand.args?.version;
      if (!version) { incomplete = true; continue; }
      const auto = hand.args?.released ?? (record?.handoff?.at === hand.at && record.handoff.released === true);
      if (auto) {
        completions.push(hand.at);
        continue;
      }
      const later = logs.slice(first + 1);
      const stop = later.findIndex((line) => line.op === 'hand-off' || line.args?.took_back);
      const firstAttempt = stop < 0 ? later : later.slice(0, stop);
      const review = firstAttempt.find((line) => ['accept', 'return-for-revision'].includes(line.op) && named(line) && line.args?.version === version);
      const completion = later.find((line) => line.op === 'accept' && named(line) || line.op === 'hand-off' && line.args?.released);
      if (completion) completions.push(completion.at);
      if (!review) {
        if (record?.handoff?.at === hand.at && record.handoff.accepted || stop >= 0) incomplete = true;
        continue;
      }
      const period = periodAt(hand.at);
      if (!period) { incomplete = true; continue; }
      const item = { id, title, by: clean(review.by), at: review.at, handedOff: hand.at, version,
        accepted: review.op === 'accept', why: clean(review.args?.why) };
      period.reviews.push(item);
      if (completion && Number.isFinite(hand.args?.size) && (!hand.args?.unit || hand.args.unit === period.value.unit)) {
        const snapScale = record?.handoff?.snapshot?.pricing?.scale;
        const scaleId = snapScale?.id ?? period.value.scaleId ?? null;
        const scaleRev = scaleId ? String(snapScale?.rev ?? period.value.scaleRev ?? '1') : null;
        refs.push({ ...item, completed: completion.at, size: hand.args.size, unit: period.value.unit,
          scaleId, scaleRev,
          waitDays: Math.max(0, (Date.parse(review.at) - Date.parse(hand.at)) / DAY),
          spill: hand.args.spill ?? null, reworked: !item.accepted });
      }
    } catch {
      incomplete = true;
    }
  }

  const lastReview = events.findLast((event) => event.reviewOf);
  const start = lastReview?.at ?? periods[0]?.at;
  const limit = periods.at(-1)?.value;
  const activeUnit = limit?.unit ?? 'days';
  const inWindow = refs.filter((item) => {
    const ts = Date.parse(item.completed);
    return Number.isFinite(ts) && ts >= now - 90 * DAY && ts <= now + DAY;
  });
  const recent = inWindow.filter((item) => item.unit === activeUnit);
  const excludedIncompatible = inWindow.length - recent.length;

  const grouped = Map.groupBy(recent, (item) => item.size);
  const groups = [...grouped].sort(([a], [b]) => a - b).map(([size, items]) => {
    const reviewedItems = items.filter((item) => typeof item.accepted === 'boolean');
    const waitItems = items.filter((item) => Number.isFinite(item.waitDays));
    const reworkedItems = items.filter((item) => typeof item.reworked === 'boolean');
    const firstPass = reviewedItems.filter((item) => item.accepted).length;
    const reviewed = reviewedItems.length;
    return {
      size,
      ...(currentScale ? { sizeLabel: formatSize(size, { unit: limit?.unit, scale: currentScale }) } : {}),
      firstPass,
      reviewed,
      total: items.length,
      firstPassRate: reviewed ? Math.round((firstPass / reviewed) * 100) : null,
      waitDays: waitItems.length ? Math.round(10 * waitItems.reduce((sum, item) => sum + item.waitDays, 0) / waitItems.length) / 10 : null,
      waitKnown: waitItems.length,
      spill: items.length && items.every((item) => item.spill !== null && item.spill !== undefined)
        ? items.reduce((sum, item) => sum + item.spill, 0) : null,
      reworked: reworkedItems.length ? reworkedItems.filter((item) => item.reworked).length : null,
      reworkedKnown: reworkedItems.length,
      refs: items.map(({ id, title, imported, link, source }) => ({
        id,
        title,
        ...(imported ? { imported: true, source } : {}),
        ...(link ? { link } : {}),
      })),
    };
  });
  const allReviewed = recent.filter((item) => typeof item.accepted === 'boolean');
  const usual = allReviewed.length ? allReviewed.filter((item) => item.accepted).length / allReviewed.length : 0;
  const comparable = groups.findLast((group) => group.reviewed >= 2 && group.firstPass / group.reviewed >= usual);
  const proposed = comparable?.size ?? limit?.n;
  const evidence = {
    window: { from: new Date(now - 90 * DAY).toISOString(), to: new Date(now).toISOString() },
    unit: limit?.unit ?? 'days',
    ...(currentScale ? { scale: currentScale, proposedLabel: proposed != null ? formatSize(proposed, { unit: limit?.unit, scale: currentScale }) : null } : {}),
    groups,
    proposed,
    usualRate: allReviewed.length ? Math.round(usual * 100) : null,
    sampleCount: recent.length,
    excludedIncompatible,
    why: comparable ? 'The largest group with at least two comparable slices that met the usual first-pass rate.'
      : 'There are too few comparable slices to support a different limit.',
  };
  const completionsSince = start ? completions.filter((at) => at > start && Date.parse(at) <= now + DAY).length : 0;
  const daysSince = start ? Math.max(0, Math.floor((now - Date.parse(start)) / DAY)) : 0;
  const due = Boolean(start && (now - Date.parse(start) >= 90 * DAY || completionsSince >= 20));
  const reviewStatus = start ? {
    due,
    since: start,
    daysSince,
    completionsSince,
    thresholdDays: 90,
    thresholdCompletions: 20,
    window: lastReview?.id ?? periods[0]?.id,
  } : null;
  return {
    incomplete,
    ...(reviewStatus ? { reviewStatus } : {}),
    ...(groups.length || excludedIncompatible > 0 ? { evidence } : {}),
    ...(due && Number.isFinite(limit?.n) ? { review: { window: lastReview?.id ?? periods[0].id, evidence } } : {}),
  };
}

export function readSettingsHistory(dir, { before, allowanceOnly, entry, now } = {}) {
  const { events, revision, current } = observed(dir);
  const periods = allowances(events).map((event) => ({ ...event, reviews: [], grants: [] }));
  const result = outcomes(dir, periods, events, { now: now ?? Date.now(), currentScale: current.config.playbook?.scale ?? null });
  const saved = events.filter((event) => event.via !== 'observed' && event.via !== 'migrate');
  const selected = entry && saved.find((event) => event.id === entry);
  const saves = saved.filter((event) => !allowanceOnly || event.changes.some((change) => change.path === '/allowance')).reverse();
  const cursor = before ? saves.findIndex((event) => event.id === before) : -1;
  if (before && cursor < 0) fail(400, 'That history cursor is no longer available.');
  const page = saves.slice(cursor + 1, cursor + 31);
  return {
    events: page.map(receipt), ...(selected ? { receipt: receipt(selected) } : {}), revision, periods, ...result,
    next: cursor + 31 < saves.length ? page.at(-1).id : null,
    coverage: events[0].at,
  };
}
