import { newRequestId } from './api.js';
import { holdReloadForSave, trackDraft } from './live.js';
import { h } from './ui.js';

const values = new Map();
const pending = new Set();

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

function requestFor(key, text) {
  let attempt;
  try { attempt = JSON.parse(saved(key)); } catch { /* first send */ }
  if (attempt?.text === text && attempt.id) return attempt.id;
  const id = newRequestId('reply');
  save(key, JSON.stringify({ text, id }));
  return id;
}

/** One reply draft and one pending send per thread, wherever the thread is shown. */
export function replyComposer({ frame, actions }, commentId, {
  wrapper, field = 'textarea.ta', rows = 2, label = 'Reply', placeholder = 'Reply', maxLength,
}) {
  const key = `reply/${frame.projectId}/${frame.featureId}/${commentId}`;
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
    const typed = ta.value;
    const text = typed.trim();
    if (!text) { ta.focus(); return; }
    pending.add(key);
    const releaseReload = holdReloadForSave();
    for (const field of fields()) setBusy(field.nextElementSibling, true);
    try {
      const requestId = requestFor(attemptKey, text);
      const reply = await actions.applyOpChecked('reply', [commentId, text], { base: null, requestId });
      if (!reply) return;
      save(attemptKey, '');
      if (saved(key) !== typed) return;
      save(key, '');
      for (const field of fields()) if (field.value === typed) field.value = '';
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
  return h(`div.${wrapper}`, ta, button);
}
