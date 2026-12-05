// Write-back from an outside agent: an agent working in its own harness, from a copied backlog item, says how its
// work order ended. A small text file in `.playout/updates/`, so it can be written while Playout is not running.
// Playout takes it in by itself as the state of that one order and nothing else: done, a question, or blocked.
// Decisions, the spec and settings stay with people. Each update is kept with who sent it, and a person can undo
// what it changed. Pure functions: they run in the server and in the browser.

import { Refused, planOrders, restoreOrder, setOrderState, specVersion } from './record.js';

export const UPDATE_FOLDER = '.playout/updates';
export const UPDATE_FIELDS = ['feature', 'order', 'spec', 'status', 'did', 'checks', 'folders', 'why', 'by'];
export const UPDATE_STATUSES = ['done', 'question', 'blocked'];
/** The order state each status leaves. A blocked order is held, as after a build call that did not finish. */
const STATE_OF = { done: 'done', question: 'question', blocked: 'held' };
const KEY = new RegExp(`^\\s*(?:[-*]\\s*)?(${UPDATE_FIELDS.join('|')})\\s*:\\s?(.*)$`, 'i');
const MAX = 4000;

const refuse = (message) => { throw new Refused(message); };

/**
 * An update file's text → { id, feature, order, spec, status, did, checks, folders, why, by } or the same with `error`.
 * `folders` names the labels of the code folders the outside build changed, comma separated (PL-083).
 * One "key: value" per line; a line without a key continues the one before it. Fences and headings are ignored,
 * so the lines copied from the hand-off text read the same.
 */
export function parseUpdate(text, name) {
  const id = String(name ?? '').replace(/\.(md|txt)$/i, '');
  const out = { id };
  let key = null;
  for (const raw of String(text ?? '').slice(0, MAX * 4).split(/\r?\n/)) {
    if (/^\s*(```|---\s*$|#)/.test(raw)) continue;
    const m = KEY.exec(raw);
    if (m) {
      key = m[1].toLowerCase();
      out[key] = m[2].trim();
    } else if (key && raw.trim()) {
      out[key] = `${out[key]} ${raw.trim()}`.trim();
    }
  }
  for (const k of UPDATE_FIELDS) if (out[k]) out[k] = out[k].slice(0, MAX); else delete out[k];
  if (out.status) out.status = out.status.toLowerCase().replace(/[^a-z ]/g, '').trim().replace(/^not done$/, 'blocked');
  if (!out.order) return { ...out, error: 'It does not name a work order.' };
  if (!UPDATE_STATUSES.includes(out.status)) return { ...out, error: 'Its status is not done, question or blocked.' };
  if (out.status !== 'done' && !out.why) return { ...out, error: 'It does not say why the work order is not done.' };
  return out;
}

/** Whether an update is about this feature: it names the feature, or one of its work orders when it names none. */
export function updateIsFor(record, update) {
  if (update.feature && update.feature !== record.id && update.feature !== record.title) return false;
  return Boolean(update.order) && planOrders(record).some((o) => o.id === update.order);
}

const SAME = ['order', 'spec', 'status', 'did', 'checks', 'why'];
const sameUpdate = (a, b) => SAME.every((k) => (a[k] ?? '') === (b[k] ?? ''));

/** The updates kept for one order, newest first, without the ones that only repeated an earlier one. */
export function orderUpdates(record, orderId) {
  return Object.entries(record.updates ?? {}).map(([id, u]) => ({ id, ...u }))
    .filter((u) => u.order === orderId && !u.same)
    .sort((a, b) => String(b.taken).localeCompare(String(a.taken)));
}

/**
 * Takes in one update. `written` is when the file was written, `changedAt` when the order's state last changed
 * (null when never). Returns { record, log, entry }: the update is always kept, so a person sees it, and changes
 * the order only when it still fits. An update that arrives twice, late, or for an older version of the order
 * changes nothing. `who` is the outside agent, seat 'agent'.
 */
export function takeUpdate(record, update, { who, written = who.at, changedAt = null }) {
  const entry = Object.fromEntries([...UPDATE_FIELDS.filter((k) => k !== 'feature'), 'error'].filter((k) => update[k]).map((k) => [k, update[k]]));
  Object.assign(entry, { by: update.by || who.by, written, taken: who.at });
  const order = planOrders(record).find((o) => o.id === update.order);
  const keep = (next, more) => {
    next.updates = { ...(next.updates ?? {}), [update.id]: { ...entry, ...more } };
    next.updated = who.at;
    return next.updates[update.id];
  };
  const pass = (reason, more = {}) => {
    const next = structuredClone(record);
    const kept = keep(next, { applied: false, reason, ...more });
    return { record: next, entry: kept, log: { at: who.at, by: who.by, seat: who.seat, op: 'outside-update', args: { order: update.order, status: update.status ?? null, update: update.id, applied: false, reason } } };
  };

  if (!order) refuse(`There is no work order "${update.order}".`);
  if (record.updates?.[update.id]) refuse('This update was already taken in.');
  if (update.error) return pass(update.error);
  const twin = Object.entries(record.updates ?? {}).find(([, u]) => sameUpdate(u, update));
  if (twin) return pass('The same update arrived before.', { same: twin[0] });
  const version = specVersion(record);
  if (update.spec && update.spec !== version) return pass(`It was written for spec version ${update.spec}. The work order is at version ${version} now.`);
  if (changedAt && written < changedAt) return pass('The work order changed after this was written.');
  const now = record.orders[order.id]?.state ?? 'draft';
  if (now === STATE_OF[update.status]) return pass(update.status === 'question' ? 'It already has an open question.' : `It was already ${now === 'held' ? 'held' : 'done'}.`);
  if (now === 'question') return pass('It has an open question. A person settles it first.');

  let result;
  try {
    result = setOrderState(record, order.id, STATE_OF[update.status], who, update.status === 'question' ? update.why : undefined);
  } catch (error) {
    if (error instanceof Refused) return pass(error.message);
    throw error;
  }
  const next = result.record;
  const comment = update.status === 'question' ? next.comments.at(-1)?.id : null;
  const kept = keep(next, { applied: true, before: record.orders[order.id] ?? { state: 'draft' }, ...(comment ? { comment } : {}) });
  return { record: next, entry: kept, log: { ...result.log, op: 'outside-update', args: { ...result.log.args, status: update.status, update: update.id, applied: true } } };
}

/** Why an update cannot be undone now, or null while the order is still as it left it and its question is open. */
export function cannotUndo(record, entry) {
  if (!entry.applied) return 'This update changed nothing.';
  if (entry.undone) return 'It was already undone.';
  if (entry.comment && record.comments?.find((c) => c.id === entry.comment)?.state !== 'open') return 'Its question is no longer open. Change the work order directly.';
  if ((record.orders[entry.order]?.state ?? 'draft') !== STATE_OF[entry.status]) return 'The work order changed since this update. Change it directly.';
  return null;
}

/**
 * A person undoes what an outside agent's update changed: the order goes back to the state it had, and the
 * question it opened is withdrawn. Only while the order is still as the update left it.
 */
export function undoUpdate(record, updateId, who) {
  if (!who?.seat || who.seat === 'agent') refuse('A person undoes what an outside agent reported.');
  const entry = record.updates?.[updateId];
  if (!entry) refuse('There is no such update.');
  const why = cannotUndo(record, entry);
  if (why) refuse(why);
  const result = restoreOrder(record, entry.order, entry.before ?? { state: 'draft' }, who, 'outside-undo', { order: entry.order, update: updateId }, entry.comment ?? null);
  result.record.updates[updateId] = { ...entry, undone: { by: who.by, at: who.at } };
  return result;
}

/**
 * The labels of the code folders the project's updates say an outside build changed, or null when none names any.
 * Review counts them with the folders Playout's own builds changed (checks.js, PL-083).
 * ponytail: labels split on commas; a label with a comma in it cannot be named.
 */
export function updateFolders(record) {
  const labels = Object.values(record?.updates ?? {}).flatMap((u) => String(u.folders ?? '').split(',').map((l) => l.trim()).filter(Boolean));
  return labels.length ? [...new Set(labels)] : null;
}

/** The lines an outside agent writes when it finishes or stops, filled in for one order. `labels`: the code folders. */
export function updateTemplate(record, orderId, labels = []) {
  return [
    `feature: ${record.id}`,
    `order: ${orderId}`,
    `spec: ${specVersion(record)}`,
    'status: done, question or blocked',
    'did: what you changed, in a sentence or two',
    'checks: the commands you ran and whether they passed',
    ...(labels.length > 1 ? [`folders: the folders you changed, comma separated, of ${labels.join(', ')}`] : []),
    'why: when it is not done, your question or what blocks it',
    'by: your name, for example Codex',
  ];
}
