// What a visitor sees before they are in (spec 17.5): the key, a name and a seat. And what they see
// when the owner removes them or turns sharing off. The owner never sees any of this.

import { api } from '../api.js';
import { getState, select } from '../state.js';
import { SEATS, clear, h, icon } from '../ui.js';
import { rights } from './share.js';

// Read before the router touches the address.
const KEY = new URLSearchParams(location.search).get('key');

let scrim = null;
let showing = null; // 'join' | 'closed'
let watching = false;

/** The key in a pasted link, or the key itself. */
function keyIn(text) {
  const value = text.trim();
  if (!value) return null;
  try { return new URL(value).searchParams.get('key'); } catch { return /^[\w-]{10,}$/.test(value) ? value : null; }
}

function cover(kind, label, ...content) {
  showing = kind;
  for (const t of document.querySelectorAll('.toasts > :not(.keep)')) t.remove(); // words kept from a closed field stay
  const box = h('div.dlg.join', { attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': label } }, content);
  // .dlg-scrim also holds back the app's keyboard shortcuts.
  const next = h(`div.dlg-scrim.join-scrim.is-${kind}`, box);
  scrim?.remove();
  scrim = next;
  document.body.append(scrim);
  const app = document.getElementById('app');
  if (app) app.inert = true;
  scrim.querySelector('[autofocus]')?.focus({ preventScroll: true });
}

const head = (title, ...text) => h('div.join-h', h('span.join-brand', icon('brand'), 'Playout'), h('h2', title), h('p', text));

function showJoin() {
  if (showing === 'join') return;
  let key = KEY;
  let seat = null;
  const name = h('input.in', { attrs: { autofocus: true, maxlength: 60, autocomplete: 'name', 'aria-label': 'Your name', placeholder: 'How others will see you' } });
  const link = h('input.in.mono', { attrs: { 'aria-label': 'The link you were sent', placeholder: `http://${location.host}/?key=…`, spellcheck: 'false' } });
  const linkField = h('div.field', { hidden: Boolean(key) }, h('label', 'The link you were sent'), link);
  const seats = h('div.join-seats', { attrs: { role: 'radiogroup', 'aria-label': 'Your seat' } });
  const err = h('p.join-err', { attrs: { role: 'alert' } });
  const go = h('button.btn.pri.wide', { type: 'submit' }, 'Join', h('kbd', 'Enter'));

  const paintSeats = () => {
    const had = seats.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    clear(seats, ['product', 'engineering'].map((id) => h(`button.join-seat${seat === id ? '.on' : ''}`, {
      type: 'button', data: { k: id }, attrs: { role: 'radio', 'aria-checked': String(seat === id) },
      onclick: () => { seat = id; err.textContent = ''; paintSeats(); },
    }, h(`i.av${seat === id ? '.f' : ''}`, SEATS[id].short), h('strong', SEATS[id].name), h('span', SEATS[id].does))));
    if (had) seats.querySelector(`[data-k="${had}"]`)?.focus({ preventScroll: true });
  };
  paintSeats();

  const form = h('form.join-b', {
    onsubmit: async (e) => {
      e.preventDefault();
      if (go.disabled) return;
      const given = linkField.hidden ? key : keyIn(link.value);
      if (!name.value.trim()) { err.textContent = 'Give your name.'; name.focus(); return; }
      if (!seat) { err.textContent = 'Pick a seat.'; seats.querySelector('button').focus(); return; }
      if (!given) { err.textContent = 'Paste the whole link you were sent. It ends in ?key= and a code.'; link.focus(); return; }
      go.disabled = true;
      go.classList.add('busy');
      err.textContent = '';
      try {
        await api.join({ key: given, name: name.value.trim(), seat });
        location.replace(location.pathname);
      } catch (error) {
        err.textContent = error.message;
        go.disabled = false;
        go.classList.remove('busy');
        if (error.status === 401) { linkField.hidden = false; link.focus(); }
        if (error.status === 403) showClosed();
      }
    },
  },
    h('div.field', h('label', 'Your name'), name),
    h('div.field', h('span.lbl', 'Your seat'), seats, h('small', 'The record shows your name and seat on everything you do.')),
    linkField,
    err,
    go);

  cover('join', 'Join this Playout',
    head('You are joining someone’s Playout', 'It runs on their computer at ', h('span.mono', location.host), '. Say who you are.'),
    form,
    h('div.join-f', rights('You')));
}

/** `atStart`: the page opened without a key that works, so whether this person was ever in is not known. */
function showClosed({ atStart = false } = {}) {
  if (showing === 'closed') return;
  const link = h('input.in.mono', { attrs: { autofocus: true, 'aria-label': 'The new link', placeholder: `http://${location.host}/?key=…`, spellcheck: 'false' } });
  const err = h('p.join-err', { attrs: { role: 'alert' } });
  cover('closed', atStart ? 'This Playout needs its link' : 'You are signed out',
    atStart
      ? head('This Playout opens with its link', 'It runs on someone’s computer, and only the link they shared opens it. If you were in before, the owner removed you, turned sharing off, or restarted it. Nothing you did is lost: it is in the project’s record.')
      : head('You are signed out of this Playout', 'The owner removed you, turned sharing off, or restarted it. Nothing you did is lost: it is in the project’s record.'),
    h('form.join-b', {
      onsubmit: (e) => {
        e.preventDefault();
        let url = null;
        try { url = new URL(link.value.trim()); } catch { url = null; }
        if (!url || !/^https?:$/.test(url.protocol) || !url.searchParams.get('key')) { err.textContent = 'Paste the whole link. It starts with http and ends in ?key= and a code.'; return link.focus(); }
        location.assign(url.href);
      },
    },
      h('div.field', h('label', atStart ? 'Paste the link here' : 'Have a new link? Paste it here'), link),
      err,
      h('button.btn.pri.wide', { type: 'submit' }, 'Open the link', h('kbd', 'Enter')),
      h('p.join-small', 'Otherwise ask the owner for the current link.')));
}

// A visitor's access can end while the page is open. Asking who we are says so.
async function check() {
  if (showing === 'closed') return;
  try {
    const me = await api.me();
    if (!me.owner && !me.name) showJoin();
  } catch (error) {
    if (error.status === 401) showClosed();
  }
}

function watch() {
  if (watching) return;
  watching = true;
  setInterval(() => { if (document.visibilityState === 'visible') check(); }, 15000);
  addEventListener('focus', check);
  select((s) => [s.conn, s.errors.projects, s.errors.project, s.errors.feature], () => {
    const { conn, errors } = getState();
    if (conn === 'lost' || errors.projects || errors.project || errors.feature) check();
  });
}

// Deferred a tick: the store is imported by modules that import this one.
queueMicrotask(() => {
  select((s) => s.refused, (refused) => { if (refused) showClosed({ atStart: true }); });
  select((s) => s.me, (me) => {
    if (!me || me.owner !== false) return;
    watch();
    if (!me.name) return showJoin();
    // Joined already: the key has done its work and should not stay in the address bar.
    if (KEY) history.replaceState(history.state, '', location.pathname);
  });
});
