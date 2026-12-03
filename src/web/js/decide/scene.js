import { DEFS } from '../../../core/shapes.js';
import { wireParts } from '../../../core/record.js';
import { composeOver } from '../../../core/wire.js';

const equal = (a, b) => Object.is(a, b) || Boolean(a && b && typeof a === 'object' && typeof b === 'object' &&
  Array.isArray(a) === Array.isArray(b) && Object.keys(a).length === Object.keys(b).length &&
  Object.keys(a).every((key) => Object.hasOwn(b, key) && equal(a[key], b[key])));

const common = (items, key) => items.every((item) => equal(item?.[key], items[0]?.[key])) ? items[0]?.[key] : undefined;
const fields = (items, excluded = []) => Object.fromEntries(Object.entries(items[0])
  .filter(([key]) => !excluded.includes(key) && common(items, key) !== undefined));

/** Match each part once, keeping the drawing order and preferring exact matches to repeated ids. */
function sharedList(lists, match, merge) {
  const available = lists.slice(1).map((list) => [...(list ?? [])]);
  return (lists[0] ?? []).flatMap((part) => {
    const indexes = available.map((list) => {
      const exact = list.findIndex((other) => equal(part, other));
      return exact >= 0 ? exact : list.findIndex((other) => match(part, other));
    });
    if (indexes.includes(-1)) return [];
    const shared = merge([part, ...indexes.map((index, i) => available[i][index])]);
    if (!shared) return [];
    indexes.forEach((index, i) => available[i].splice(index, 1));
    return [shared];
  });
}

function sharedNodes(bodies) {
  return sharedList(bodies, (a, b) => a.t === b.t && (a.id || b.id
    ? Boolean(a.id && a.id === b.id)
    : Boolean(a.c && b.c && a.title === b.title)), (nodes) => {
    const out = fields(nodes, ['c']);
    if (nodes[0].c) {
      out.c = sharedNodes(nodes.map((node) => node.c));
      if (!out.c.length && !out.title) return null;
    }
    if (out.t === 'seg' && out.items && out.active === undefined) out.active = -1;
    const shape = DEFS.Node[2][out.t];
    return shape && Object.keys(shape).every((key) => key.endsWith('?') || Object.hasOwn(out, key)) ? out : null;
  });
}

const sharedControls = (lists) => sharedList(lists, () => false, ([part]) => part);

function sharedBar(bars) {
  if (bars.some((bar) => !bar)) return null;
  const out = fields(bars, ['body', 'lead', 'trail']);
  for (const key of ['lead', 'trail']) {
    const items = sharedControls(bars.map((bar) => bar[key]));
    if (items.length) out[key] = items;
  }
  return out;
}

function sharedNav(bars) {
  const bar = sharedBar(bars);
  return bar && (bar.title || bar.back || bar.lead || bar.trail) ? bar : undefined;
}

function sharedTabs(wires) {
  if (wires.some((wire) => !wire.tabs)) return undefined;
  const tabs = wires.map((wire) => wire.tabs);
  const items = sharedControls(tabs.map((tab) => tab.items));
  if (!items.length) return undefined;
  const selected = tabs[0].items[tabs[0].active];
  const active = tabs.every((tab) => equal(tab.items[tab.active], selected)) ? items.findIndex((item) => equal(item, selected)) : -1;
  return { items, active };
}

function sharedSheet(wires) {
  const sheets = wires.map((wire) => wire.sheet);
  const first = sheets[0];
  if (!first || !sheets.every((sheet) => sheet && (first.id ? sheet.id === first.id : first.title && sheet.title === first.title))) return null;
  const body = sharedNodes(sheets.map((sheet) => sheet.body));
  const bar = sharedBar(sheets);
  return body.length || bar.lead || bar.trail ? { ...bar, body } : null;
}

/** Retain agreed screen content and leave values that change between options out of the setup. */
function sharedScreen(wires) {
  if (wires.length < 2 || wires.some((wire) => !wire || wire.over)) return null;
  const tabs = sharedTabs(wires);
  const first = wires[0];
  if (first.panes && wires.every((wire) => wire.panes?.length === first.panes.length)) {
    const panes = first.panes.map((pane, i) => {
      const peers = wires.map((wire) => wire.panes[i]);
      if (!peers.every((peer) => peer.role === pane.role && peer.w === pane.w && peer.id === pane.id)) return null;
      return { ...fields(peers, ['body', 'nav']), nav: sharedNav(peers.map((peer) => peer.nav)), body: sharedNodes(peers.map((peer) => peer.body)) };
    });
    if (panes.every(Boolean) && (tabs || panes.some((pane) => pane.nav || pane.body.length))) return { panes, tabs };
  }
  const nav = sharedNav(wires.map((wire) => wire.nav));
  const body = sharedNodes(wires.map((wire) => wire.body));
  const sheet = sharedSheet(wires);
  return nav || tabs || body.length || sheet ? { nav, tabs, body, ...(sheet ? { sheet } : {}) } : null;
}

/** The frame at the beginning of the decision, independent of the option being previewed. */
export function startingWire(record, path, decision) {
  if (decision.start?.wire) return decision.start.wire;
  const options = (d) => d.options.map((option) => option.wire);
  const wires = options(decision);
  const previous = path.slice(0, Math.max(0, path.findIndex((d) => d.id === decision.id))).reverse();
  const chosenScreen = (id) => previous.filter((earlier) => earlier.screen === id)
    .map((earlier) => earlier.options.find((option) => option.id === record.choices[earlier.id]?.option)?.wire)
    .find((wire) => wire && !wire.over && !wire.alert);
  const established = chosenScreen(decision.screen);
  if (established) return established;

  const over = common(wires, 'over');
  if (over) {
    const under = chosenScreen(over) ?? path.filter((item) => item.id !== decision.id && item.screen === over)
      .map((item) => sharedScreen(options(item))).find(Boolean);
    const sheet = wires.length > 1 ? sharedSheet(wires) : null;
    const namesControl = (wire) => wireParts(wire).some(({ label }) => namesAction(decision.when, label));
    if (under && (!sheet || (namesControl(under) && !namesControl({ sheet })))) return under;
    if (sheet) return composeOver({ over, sheet }, under ?? { body: [] });
  }
  const shared = sharedScreen(wires);
  if (shared) return shared;

  const name = (over ?? decision.screen ?? '').replace(/[-_]/g, ' ');
  return { nav: name ? { title: name[0].toUpperCase() + name.slice(1) } : undefined, body: [] };
}

const words = (text) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
const verbs = /\b(?:taps?|clicks?|press(?:es)?|selects?|chooses?|toggles?|checks?|enters?|types? in|fills? in|turns? (?:on|off)) (?:on )?(?:the )?(?:(?:button|tab|field|toggle) (?:labeled|called) )?/gu;

export function namesAction(when = '', label) {
  const name = words(label);
  if (name.length < 2) return false;
  const line = words(when);
  return [...line.matchAll(verbs)].some((match) => {
    if (/\b(?:never|not|don t|doesn t) $/.test(line.slice(0, match.index))) return false;
    const after = line.slice(match.index + match[0].length);
    return after === name || (after.startsWith(`${name} `) && /^(?:button|tab|field|toggle|to|then|and|before|after|in|on)\b/.test(after.slice(name.length + 1)));
  });
}

const controls = '.wf-btn, .wf-nb, .wf-segi, .wf-tbtn, .wf-tab, .wf-switch, .wf-stepctl, .wf-entry, .wf-chip, .wf-act, .wf-row';
function labels(el) {
  const field = el.closest('.wf-main')?.getAttribute('aria-label');
  const row = el.matches('.wf-switch, .wf-stepctl') ? el.closest('.wf-row') : el;
  return [el.getAttribute('aria-label'), field, row?.querySelector('.wf-t')?.textContent, el.textContent].filter(Boolean);
}

/** Only annotate an element that the renderer drew and that the trigger identifies unambiguously. */
export function drawnAction(drawing, decision) {
  const labelMatches = (element) => labels(element).some((label) => namesAction(decision.when, label));
  const enabled = (element) => !element.closest('[aria-disabled="true"]');
  const from = decision.start?.action ?? common(decision.options.map((option) => option.wire?.alert), 'from');
  if (from) {
    const parts = [...drawing.querySelectorAll('[data-part]')].filter((el) => el.dataset.part === from && enabled(el));
    if (parts.length === 1) return parts[0];
    if (parts.length > 1) {
      const matches = parts.filter(labelMatches);
      return matches.length === 1 ? matches[0] : null;
    }
    if (decision.start?.action) return null;
  }
  const matches = [...drawing.querySelectorAll(controls)].filter((el) => enabled(el) && labelMatches(el));
  const mostSpecific = matches.filter((el) => !matches.some((other) => other !== el && el.contains(other)));
  return mostSpecific.length === 1 ? mostSpecific[0] : null;
}
