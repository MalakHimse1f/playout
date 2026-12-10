// The top bar's shared pieces, used by every view: brand, breadcrumb, the seat switch, and the people present.

import { activityButton } from './activity.js';
import { askButton } from './ask.js';
import './settings/join.js';
import { openShare, shareButton } from './settings/share.js';
import { actions, getState, select } from './state.js';
import { h, icon, initials, popover, SEATS, seatName, toast } from './ui.js';

// Agent activity (PL-216), Ask and Share are on every bar. As an element they start when the bar is on the page and stop when
// it leaves, so no view has to pass them anything.
customElements.define('po-tools', class extends HTMLElement {
  connectedCallback() {
    this.cleanups = [];
    this.replaceChildren(activityButton(this.cleanups), askButton(this.cleanups), shareButton(this.cleanups));
  }

  disconnectedCallback() {
    this.cleanups?.splice(0).forEach((fn) => fn());
  }
});

/**
 * The top bar. `crumbs`: [{ label, href? }]; the last one is the current place.
 * `center` and `right` are nodes. `lead` goes before the brand (the left-pane button in the workspace).
 */
export function topBar({ crumbs = [], center = null, right = [], lead = null } = {}) {
  return h('header.top',
    h('div.top-l',
      lead,
      h('a.brand', { href: '/', attrs: { 'aria-label': 'Playout, all projects' } }, icon('brand'), h('span', 'Playout')),
      crumbs.length ? h('nav.crumb', { attrs: { 'aria-label': 'Where you are' } }, crumbs.map((c, i) => [
        h('i'),
        i === crumbs.length - 1 ? h('b', { title: c.label }, c.label) : c.href ? h('a', { href: c.href, title: c.label }, c.label) : h('span', c.label),
      ])) : null),
    h('div.top-c', center),
    h('div.top-r', right.length ? [...right.slice(0, -1), h('po-tools'), right.at(-1)] : null));
}

/** The round button with my initials and my seat. Opens the name and seat switch. Keeps itself up to date. */
export function seatControl(cleanups) {
  const btn = h('button.seat', { type: 'button', attrs: { 'aria-label': 'Your name and seat' } });
  const paint = (me) => {
    btn.replaceChildren(h('i', { style: { fontStyle: 'normal' } }, initials(me?.name)), h('b', SEATS[me?.seat]?.short ?? '?'));
    btn.title = me ? `${me.name}, ${seatName(me.seat)}. Change your name or seat` : 'Your name and seat';
  };
  cleanups.push(select((s) => s.me, paint));
  btn.addEventListener('click', () => openSeat(btn));
  return btn;
}

const THEME_KEY = 'playout-theme';
const applyTheme = (theme) => {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  else delete root.dataset.theme;
};
globalThis.addEventListener?.('storage', (event) => {
  if (event.key !== null && event.key !== THEME_KEY) return;
  applyTheme(event.newValue);
  const choice = document.querySelector(`.theme-picker input[value="${document.documentElement.dataset.theme ?? 'system'}"]`);
  if (choice) choice.checked = true;
});

function themePicker() {
  const selected = document.documentElement.dataset.theme ?? 'system';
  return h('fieldset.theme-picker', {
    onchange: (event) => {
      const theme = event.target.value;
      applyTheme(theme);
      try { localStorage.setItem(THEME_KEY, theme); } catch {}
    },
  }, h('legend', 'Appearance'), h('div.seg',
    ['System', 'Light', 'Dark'].map((label) => {
      const value = label.toLowerCase();
      return h('label.theme-choice',
        h('input.sr', { type: 'radio', name: 'playout-theme', value, checked: selected === value }),
        label);
    })));
}

function openSeat(anchor) {
  popover(anchor, (close) => {
    const me = getState().me ?? { name: '', seat: 'product', owner: true };
    // Owner (PL-612) is only the machine owner's: a shared link offers product and engineering.
    const seats = me.owner === false ? ['product', 'engineering'] : ['owner', 'product', 'engineering', 'lead'];
    const name = h('input.in', { value: me.name ?? '', attrs: { 'aria-label': 'Your name', maxlength: 60, autocomplete: 'name' } });
    const project = getState().project;
    const outcomesHref = project ? `/p/${encodeURIComponent(project.id)}/outcomes?from=${encodeURIComponent(location.pathname)}` : null;
    const save = async (seat) => {
      const next = { name: name.value.trim() || me.name, seat: seat ?? getState().me?.seat ?? me.seat };
      if (!next.name) { name.setAttribute('aria-invalid', 'true'); name.focus(); return; }
      if (next.name === getState().me?.name && next.seat === getState().me?.seat) return;
      try {
        await actions.setMe(next);
        const onOutcomes = /\/outcomes\/?$/.test(location.pathname);
        toast(`You are ${next.name}, ${seatName(next.seat)}`, (seat === 'lead' || seat === 'owner') && outcomesHref && !onOutcomes
          ? { action: { label: 'Open Outcomes', on: () => { const a = h('a', { href: outcomesHref }); document.body.append(a); a.click(); a.remove(); } } }
          : undefined);
        if (seat) close();
      } catch (error) {
        toast(error.message, { quiet: true });
      }
    };
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); close(); } });
    name.addEventListener('change', () => save());
    return h('div',
      h('div.pop-h', h('b', 'You'), 'Your name and seat go on everything you do here.'),
      h('div.pop-b', name),
      h('div.pop-sep'),
      seats.map((seat) => h('button.pop-r', { type: 'button', onclick: () => save(seat), attrs: { 'aria-pressed': String(seat === me.seat) } },
        h(`i.av${seat === me.seat ? '.f' : ''}`, SEATS[seat].short),
        h('strong', SEATS[seat].name),
        h('span', SEATS[seat].does),
        seat === me.seat ? h('i.dot') : null)),
      h('div.pop-sep'),
      themePicker(),
      h('div.pop-sep'),
      outcomesHref ? h('a.pop-r', { href: outcomesHref, onclick: () => close() },
        icon('gauge'),
        h('strong', 'Outcomes'),
        h('span', 'Slice sizes, send-backs and exceptions for this project')) : null,
      h('button.pop-r', { type: 'button', onclick: () => { close(); openShare(anchor); } },
        icon('people'),
        h('strong', me.owner === false ? 'You are a visitor' : me.share?.on ? 'Sharing is on' : 'Share'),
        h('span', me.owner === false ? 'See what you may do here' : me.share?.on ? 'The link, who joined, and how to end it' : 'Let others in on your network')),
      h('div.pop-f', me.owner === false ? 'You joined through a shared link.' : 'This is your own Playout. Your seat sets what you can change.'));
  });
}

/** Avatars of the other people here. Hidden when nobody else is. */
export function peopleList(cleanups) {
  const box = h('button.pres', { type: 'button', attrs: { 'aria-label': 'Also here' }, hidden: true });
  cleanups.push(select((s) => s.people, (people) => {
    box.hidden = !people?.length;
    box.replaceChildren(...(people ?? []).slice(0, 4).map((p) => h(`i.av${p.seat === 'product' ? '.f' : ''}`, { title: `${p.name}, ${seatName(p.seat)}` }, initials(p.name))));
  }));
  box.addEventListener('click', () => {
    const people = getState().people ?? [];
    popover(box, h('div',
      h('div.pop-h', h('b', 'Also here'), people.length === 1 ? 'One other person has this open.' : `${people.length} other people have this open.`),
      people.map((p) => h('div.pop-r', h(`i.av${p.seat === 'product' ? '.f' : ''}`, initials(p.name)), h('strong', p.name, h('em', seatName(p.seat))), h('span', p.feature ? `On ${p.feature}` : 'On the project')))));
  });
  return box;
}

/** A calm full-area message: loading, empty or error. `acts` are buttons. */
export function stateBlock({ title, text, acts = [], glyph = null, cls = '' }) {
  return h(`div.empty${cls ? `.${cls}` : ''}`, glyph ? h('div.glyph', icon(glyph)) : null, title ? h('h3', title) : null, text ? h('p', text) : null, acts.length ? h('div.acts', acts) : null);
}

/** Skeleton rows while something loads. */
export const skeleton = (rows = 4) => h('div.skel-rows', { attrs: { 'aria-busy': 'true', 'aria-label': 'Loading' } },
  Array.from({ length: rows }, (_, i) => h('span.skel', { style: { width: `${[72, 54, 88, 40, 64][i % 5]}%` } })));
