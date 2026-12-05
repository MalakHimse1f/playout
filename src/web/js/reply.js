import { newRequestId } from './api.js';
import { holdReloadForSave, trackDraft } from './live.js';
import { pathWarning } from './path-warn.js';
import { h, modKey, toast } from './ui.js';

const values = new Map();
const pending = new Set();
const replyKey = (frame, id) => `reply/${frame.projectId}/${frame.featureId}/${id}`;

function saved(key) {
  if (values.has(key)) return values.get(key);
  try { return sessionStorage.getItem(key) ?? ''; } catch { return ''; }
}

function save(key, value) {
  if (value) values.set(key, value);
  else values.delete(key);
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch { /* the draft survives repaints in memory */ }
}

function requestsOf(key) {
  let stored;
  try { stored = JSON.parse(saved(key)); } catch { return new Map(); }
  return new Map(Array.isArray(stored) ? stored : stored?.id ? [[stored.text, stored.id]] : []);
}

function saveRequests(key, requests) {
  save(key, requests.size ? JSON.stringify([...requests]) : '');
}

function requestFor(key, text) {
  const requests = requestsOf(key);
  if (requests.has(text)) return requests.get(text);
  const id = newRequestId('reply');
  requests.set(text, id);
  saveRequests(key, requests);
  return id;
}

/** Keep the draft readable if this discussion closes while it is being written. */
export function closedReply({ frame }, commentId) {
  const value = saved(replyKey(frame, commentId));
  if (!value.trim()) return null;
  const text = h('textarea.ta', { value, readOnly: true, rows: 2, attrs: { 'aria-label': 'Unsent reply' } });
  return h('div.closed-reply', h('small', 'Unsent reply'), text,
    h('button.btn.sm', { type: 'button', onclick: async () => {
      try {
        await navigator.clipboard.writeText(value);
        toast('Reply draft copied', { quiet: true });
      } catch {
        text.focus();
        text.select();
        toast(`This browser blocked copying. The draft is selected: press ${modKey()} C to copy it.`, { ms: 6000 });
      }
    } }, 'Copy draft'));
}

/** One reply draft and one pending send per thread, wherever the thread is shown. */
export function replyComposer({ frame, actions }, commentId, {
  wrapper, field = 'textarea.ta', rows = 2, label = 'Reply', placeholder = 'Reply', maxLength,
}) {
  const key = replyKey(frame, commentId);
  const attemptKey = `reply-request/${frame.projectId}/${frame.featureId}/${commentId}`;
  const ta = h(field, { value: saved(key), data: { k: key }, attrs: { rows, 'aria-label': label, placeholder, maxlength: maxLength } });
  if (ta.value) trackDraft(ta);
  const fields = () => document.querySelectorAll(`textarea[data-k="${CSS.escape(key)}"]`);
  ta.addEventListener('input', () => {
    save(key, ta.value);
    for (const other of fields()) {
      if (other === ta) continue;
      other.value = ta.value;
      trackDraft(other);
    }
  });
  const setBusy = (button, busy) => {
    button.disabled = busy;
    button.classList.toggle('busy', busy);
  };
  const send = async () => {
    if (pending.has(key)) return;
    // Sent as written; spaces only are no reply.
    const text = ta.value;
    if (!text.trim()) { ta.focus(); return; }
    pending.add(key);
    const releaseReload = holdReloadForSave();
    for (const field of fields()) setBusy(field.nextElementSibling, true);
    try {
      const requestId = requestFor(attemptKey, text);
      const reply = await actions.applyOpChecked('reply', [commentId, text], { base: null, requestId });
      if (!reply) return;
      const requests = requestsOf(attemptKey);
      requests.delete(text);
      saveRequests(attemptKey, requests);
      if (saved(key) !== text) return;
      save(key, '');
      for (const field of fields()) if (field.value === text) field.value = '';
    } finally {
      pending.delete(key);
      for (const field of fields()) setBusy(field.nextElementSibling, false);
      releaseReload();
    }
  };
  ta.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      event.stopPropagation();
      send();
    }
  });
  const button = h('button.btn.sm', { type: 'button', onclick: send }, 'Reply');
  setBusy(button, pending.has(key));
  return h(`div.${wrapper}`, ta, pathWarning(ta), button);
}
