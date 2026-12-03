// Controls the browser draws badly: a disclosure in place of <details>, and a listbox in place of <select>.
// Both are real buttons, work by mouse, touch and keyboard, and move on the app's springs.

import { h, icon, popover, reducedMotion } from './ui.js';

const ease = () => getComputedStyle(document.documentElement).getPropertyValue('--spring').trim() || 'cubic-bezier(.2,.9,.25,1.15)';

/**
 * Two short strokes that turn from a plus into a minus: the disclosure mark. It also marks a button of a screen's
 * own that opens something in place: put it straight inside the element that carries aria-expanded.
 */
export const disclosureMark = () => h('span.dz-mark', { attrs: { 'aria-hidden': 'true' } }, h('i'), h('i'));

let disclosures = 0;
/**
 * A section that opens in place. `summary` is the always-visible line (nodes or text), `body` a node or
 * () => node built the first time it opens. `open` is the starting state; `onToggle(open)` hears every change.
 */
export function disclosure({ key, summary, body, open = false, onToggle, cls = '' }) {
  const id = `dz-${++disclosures}`;
  const inner = h('div.dz-in');
  const panel = h('div.dz-b', { id, attrs: { role: 'region' } }, inner);
  let built = false;
  const build = () => {
    if (built) return;
    built = true;
    inner.append(...[].concat(typeof body === 'function' ? body() : body).filter(Boolean));
  };
  const head = h('button.dz-h', { type: 'button', data: key ? { k: key } : undefined, attrs: { 'aria-expanded': String(open), 'aria-controls': id } },
    h('span.dz-s', summary), disclosureMark());
  const el = h(`div.dz${cls ? `.${cls}` : ''}${open ? '.open' : ''}`, head, panel);
  // A body given as nodes is there from the start, so code can reach into it; a function waits for the first open.
  if (open || typeof body !== 'function') build();
  if (!open) panel.hidden = true;
  let anim;
  const set = (next) => {
    if (next === el.classList.contains('open')) return;
    build();
    anim?.cancel();
    head.setAttribute('aria-expanded', String(next));
    el.classList.toggle('open', next);
    const from = next ? 0 : panel.offsetHeight;
    panel.hidden = false;
    const to = next ? panel.scrollHeight : 0;
    onToggle?.(next);
    if (reducedMotion()) { panel.hidden = !next; return; }
    panel.style.overflow = 'clip';
    anim = panel.animate([
      { height: `${from}px`, opacity: next ? 0 : 1, filter: next ? 'blur(4px)' : 'blur(0)' },
      { height: `${to}px`, opacity: next ? 1 : 0, filter: next ? 'blur(0)' : 'blur(3px)' },
    ], { duration: next ? 420 : 240, easing: next ? ease() : 'cubic-bezier(.4,0,.2,1)' });
    anim.finished.then(() => { panel.style.overflow = ''; if (!next) panel.hidden = true; }).catch(() => {});
  };
  head.addEventListener('click', () => set(!el.classList.contains('open')));
  return Object.assign(el, { setOpen: set });
}

/** Up and down chevrons, drawn: the picker's mark. Not the browser's triangle. */
const updown = () => {
  const t = document.createElement('template');
  t.innerHTML = '<svg class="pk-ud" viewBox="0 0 12 16" aria-hidden="true"><path d="M3 6l3-3 3 3M3 10l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  return t.content.firstElementChild;
};

let pickers = 0;
/**
 * A listbox picker. `options`: [{ id, name, hint?, disabled?, group? }]. Same arguments as the old select():
 * picker(key, label, options, value, pick, { disabled, placeholder, cls }).
 * Arrow keys, Home, End and typing a letter move; Enter or Space picks; Escape closes.
 */
export function picker(key, label, options, value, pick, { disabled = false, placeholder = 'Choose', cls = '', align = 'start', mark, describe } = {}) {
  const current = options.find((o) => o.id === (value ?? ''));
  const optionLabel = (option) => [option.name, describe?.(option)].filter(Boolean).join(', ');
  const listId = `pk-${++pickers}`;
  const button = h(`button.pk${cls ? `.${cls}` : ''}${current ? '' : '.empty'}`, {
    type: 'button', disabled, data: key ? { k: key } : undefined,
    attrs: { 'aria-label': current ? `${label}: ${optionLabel(current)}` : placeholder === label ? label : `${label}: ${placeholder}`, 'aria-haspopup': 'listbox', 'aria-expanded': 'false' },
  }, h('span.pk-v', current?.name ?? placeholder), current ? mark?.(current) : null, current?.hint ? h('small.pk-h', current.hint) : null, updown());

  let popup;
  const open = () => {
    const rows = [];
    const shown = popover(button, (close) => {
      const list = h('div.pk-list', { id: listId, attrs: { role: 'listbox', 'aria-label': label } });
      let group;
      for (const o of options) {
        if (o.group && o.group !== group) { group = o.group; list.append(h('div.pk-g', { attrs: { role: 'presentation' } }, o.group)); }
        const on = o.id === (value ?? '');
        const row = h(`button.pk-o${on ? '.on' : ''}`, {
          type: 'button', disabled: o.disabled, tabindex: '-1', data: { id: o.id },
          attrs: { role: 'option', 'aria-selected': String(on), 'aria-disabled': o.disabled ? 'true' : null, 'aria-label': describe ? optionLabel(o) : null },
          onclick: () => { close(); button.focus({ preventScroll: true }); if (!on) pick(o.id); },
        }, h('span.pk-on', on ? icon('ok') : null), h('span.pk-n', o.name, mark?.(o)), o.hint ? h('small', o.hint) : null);
        rows.push(row);
        list.append(row);
      }
      const live = () => rows.filter((r) => !r.disabled);
      const move = (to) => { const l = live(); if (!l.length) return; const r = l[(to + l.length) % l.length]; r.focus({ preventScroll: true }); r.scrollIntoView({ block: 'nearest' }); };
      let typed = '', typedAt = 0;
      list.addEventListener('keydown', (e) => {
        const l = live();
        const at = l.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') { e.preventDefault(); move(at + 1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); move(at < 0 ? -1 : at - 1); }
        else if (e.key === 'Home') { e.preventDefault(); move(0); }
        else if (e.key === 'End') { e.preventDefault(); move(-1); }
        else if (e.key === 'Tab') { close(); button.focus(); }
        else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1 && /\S/.test(e.key)) {
          typed = Date.now() - typedAt > 700 ? e.key.toLowerCase() : typed + e.key.toLowerCase();
          typedAt = Date.now();
          const hit = l.findIndex((r) => r.textContent.trim().toLowerCase().startsWith(typed));
          if (hit >= 0) { e.preventDefault(); move(hit); }
        }
      });
      return list;
    }, { align, cls: 'pk-pop', minWidth: Math.min(Math.max(button.offsetWidth, 180), innerWidth - 16) });
    if (!shown) return;
    popup = shown;
    button.setAttribute('aria-expanded', 'true');
    button.setAttribute('aria-controls', listId);
    const start = rows.find((r) => r.classList.contains('on') && !r.disabled) ?? rows.find((r) => !r.disabled);
    requestAnimationFrame(() => { start?.focus({ preventScroll: true }); start?.scrollIntoView({ block: 'nearest' }); });
    const watch = new MutationObserver(() => {
      if (!shown.el.classList.contains('out')) return;
      watch.disconnect();
      if (popup !== shown) return;
      popup = null;
      button.setAttribute('aria-expanded', 'false');
      button.removeAttribute('aria-controls');
    });
    watch.observe(shown.el, { attributes: true, attributeFilter: ['class'] });
  };
  button.addEventListener('click', open);
  button.addEventListener('keydown', (e) => {
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); open(); }
  });
  // The old select's API, for code that reads the value back.
  Object.defineProperty(button, 'value', { get: () => value ?? '' });
  return Object.assign(button, {
    closePicker: () => popup?.close(),
    hasPickerFocus: () => popup?.el.contains(document.activeElement),
  });
}

/**
 * A picker that holds its own choice, for a form that reads it when it is sent. Same arguments as picker().
 * → the element; `.value` reads and sets the choice; `pick(id)` hears what the person chooses.
 */
export function formPicker(key, label, options, value, pick, props = {}) {
  const el = h('div.pk-hold');
  let now = value;
  const paint = () => {
    const held = el.contains(document.activeElement);
    const button = picker(key, label, options, now, (id) => { now = id; paint(); pick?.(id); }, props);
    el.replaceChildren(button);
    if (held) button.focus({ preventScroll: true });
  };
  paint();
  Object.defineProperty(el, 'value', { get: () => now, set: (next) => { if (next !== now) { now = next; paint(); } } });
  return el;
}
