// The concepts canvas without the DOM (PL-182): tabs, swatches, and spec.md read into one entry per data-el.
//
// spec.md has one `##` section per screen, its heading naming the screen's title or id. Inside a section each
// element is an entry: a `###` heading that is its data-el id, or a list item that starts with the id in
// backticks or bold (- `balance-today`: Ending balance…). An entry runs to the next entry or heading.

/** No allow-same-origin: a screen lives in an opaque origin and cannot reach Playout's page or API. */
export const SCREEN_SANDBOX = 'allow-scripts';
/** The demo (PL-185) runs its own scripts and forms, still in an opaque origin: no Playout page or API. */
export const APP_SANDBOX = 'allow-scripts allow-forms';

export const showTabs = (concepts) => concepts.length > 1;

/** The tab a link opens (PL-208): `?c=<n>` names concept n; anything else opens the first. */
export const conceptIndex = (concepts, c) => Math.max(0, concepts.findIndex((x) => String(x.n) === String(c ?? '')));

/** How many device frames stand side by side (PL-208): one row up to six screens, then rows as even as they go. */
export const rowColumns = (count) => (count <= 6 ? Math.max(1, count) : Math.ceil(count / Math.ceil(count / 6)));
export const tabLabel = (c) => `${c.n} · ${c.name}`;

const COLOR = /^(#[\da-f]{3,8}|(rgb|hsl|oklch|oklab|lab|lch)a?\(.*\))$/i;

/** Up to four colors from a direction's tokens: { name: value } or [{ name, value }]. */
export function swatches(tokens, max = 4) {
  const values = Array.isArray(tokens) ? tokens.map((t) => [t?.name ?? '', t?.value]) : Object.entries(tokens ?? {});
  return values.filter(([, v]) => typeof v === 'string' && COLOR.test(v.trim())).slice(0, max).map(([name, value]) => ({ name, value: value.trim() }));
}

const plain = (text) => String(text ?? '').replace(/[`*_]/g, '').trim().toLowerCase();
const HEAD = /^(#{1,6})\s+(.*)$/;
const ITEM = /^[-*+]\s+(?:`([^`]+)`|\*\*([^*]+)\*\*)\s*[:—–-]?\s*(.*)$/;

/** Whether a `##` heading names this screen. */
function names(heading, screen) {
  const h = plain(heading);
  return [plain(screen.id), plain(screen.title)].filter(Boolean)
    .some((k) => h === k || h.startsWith(`${k} `) || h.endsWith(` ${k}`) || h.includes(`(${k})`));
}

/** spec.md → [{ heading, lines }] for its `##` sections. */
function sections(md) {
  const out = [];
  for (const line of String(md ?? '').replace(/\r\n/g, '\n').split('\n')) {
    const head = HEAD.exec(line);
    if (head && head[1].length <= 2) { out.push({ heading: head[2], level: head[1].length, lines: [] }); continue; }
    out.at(-1)?.lines.push(line);
  }
  return out.filter((s) => s.level === 2);
}

/**
 * The spec for one screen of a concept: { intro, entries: [{ id, text }] }, entries in the spec's order.
 * A section is found by its heading; failing that, the screen's place among the screens.
 */
export function specFor(md, screen, screens = [screen]) {
  const all = sections(md);
  const section = all.find((s) => names(s.heading, screen)) ?? (all.some((s) => screens.some((x) => names(s.heading, x))) ? null : all[screens.indexOf(screen)]);
  if (!section) return { intro: '', entries: [] };
  const intro = [];
  const entries = [];
  for (const line of section.lines) {
    const head = HEAD.exec(line);
    const item = !head && ITEM.exec(line);
    if (head) { entries.push({ id: head[2].replace(/[`*]/g, '').trim().split(/\s+/)[0], text: [] }); continue; }
    if (item) { entries.push({ id: (item[1] ?? item[2]).trim(), text: [item[3]] }); continue; }
    (entries.at(-1)?.text ?? intro).push(line.replace(/^\s{2,}/, '')); // an item's own lines, out of its indent
  }
  return { intro: intro.join('\n').trim(), entries: entries.map((e) => ({ id: e.id, text: e.text.join('\n').trim() })) };
}

/**
 * The screen whose spec describes this data-el (a tap in the demo, PL-185), else the first screen. PL-234: `shown`,
 * the screen the tap was made on, comes first when it describes the el (a tab bar's id is on several screens) or the
 * tap was on no element; a screen that does not describe the el gives way to the first that does.
 */
export function screenOf(md, screens, el, shown = null) {
  const names = (s) => specFor(md, s, screens).entries.some((e) => e.id === el);
  const here = screens.find((s) => s.id === shown);
  if (here && (el == null || names(here))) return here;
  return screens.find(names) ?? here ?? screens[0];
}

/** The Make a demo run of concept n from the job the store holds: { state, steps, now, error }, or null. */
export function appRun(job, n) {
  if (job?.kind !== 'concept-app' || (job.app?.n ?? job.request?.concept) !== n) return null;
  const run = job.app ?? { state: 'running', now: [{ worker: 'app', label: 'Starting' }], steps: [] };
  return { ...run, state: job.state === 'running' ? 'running' : job.state, error: job.state === 'running' ? null : run.error ?? job.error };
}

/**
 * PL-186: while an Ask change runs on a concept, its demo is covered and takes no taps, so nobody plays
 * with a version about to be replaced. `working` is { n, els } of the running change; `view` is 'screens' | 'prototype'.
 */
export const prototypeLocked = (working, concept, view) => Boolean(working && concept?.app && working.n === concept.n && view === 'prototype');

/** What the toast says when a change lands: the prototype when it was on screen, else the concept. */
export const landedText = (concept, view) => (concept?.app && view === 'prototype' ? 'Prototype updated' : 'Concept updated');
