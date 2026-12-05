// The pages of a layout, the way a person sees them. A layout lists one screen per moment (`/today`,
// `/today?state=empty`). Screens are one page when they share a path, or when they draw the same surface: the same
// sheet, or the same full screen by its title (editing a habit to do at /habits/run and one to avoid at
// /habits/smoking is one sheet, "Edit Habit"). Each screen is a state of its page. Pure: no DOM, so Node tests import it.

const pathOf = (route) => String(route ?? '').split(/[?#]/)[0] || String(route ?? '');
const hasQuery = (route) => /[?#]/.test(String(route ?? ''));
const words = (text) => String(text ?? '').trim().split(/\s+/).filter(Boolean);
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
// words a shared name does not end on: "Edit a habit to" is "Edit a habit"
const LINKS = new Set(['a', 'an', 'the', 'to', 'of', 'for', 'with', 'and', 'or', 'in', 'on', 'at', 'by']);

/**
 * What a state of a page is called beside the page's own state: the words of its screen name that the page's name
 * does not have ("Today with no habits" beside "Today" is "With no habits"). A name that shares no word with the
 * page's name is kept whole.
 */
export function stateLabel(pageName, screenName) {
  const left = words(pageName).map((w) => w.toLowerCase());
  const own = words(screenName);
  if (!own.some((w) => left.includes(w.toLowerCase()))) return screenName;
  const rest = [];
  for (const w of own) {
    const at = left.indexOf(w.toLowerCase());
    if (at >= 0) left.splice(at, 1);
    else rest.push(w);
  }
  return rest.length ? capital(rest.join(' ')) : screenName;
}

/** The surface a screen draws, in its first drawn state: a sheet by its id, or a full screen by its title. */
function surfaceOf(screen) {
  const d = screen?.states?.[0]?.screen;
  if (!d || d.alert) return null;
  if (d.sheet?.id) return `sheet:${d.sheet.id}`;
  if (!d.over && d.nav?.title) return `screen:${d.nav.title}`;
  return null;
}

/** The words the names share from the start, without a trailing "to" or "a". Null when they share none. */
function sharedName(names) {
  const lists = names.map(words);
  const out = [];
  for (let i = 0; i < Math.min(...lists.map((l) => l.length)); i++) {
    const w = lists[0][i];
    if (!lists.every((l) => l[i].toLowerCase() === w.toLowerCase())) break;
    out.push(w);
  }
  while (out.length && LINKS.has(out.at(-1).toLowerCase())) out.pop();
  return out.length ? out.join(' ') : null;
}

function pageOfScreens(list) {
  const plain = list.filter((s) => !hasQuery(s.route));
  const own = plain[0] ?? list[0];
  const ordered = [own, ...list.filter((s) => s !== own)];
  // a page reached by more than one path is named by what its states share
  const paths = new Set(list.map((s) => pathOf(s.route)));
  const shared = paths.size > 1 ? sharedName((plain.length > 1 ? plain : list).map((s) => s.name)) : null;
  const name = shared ?? own.name;
  return {
    id: own.id, name, path: pathOf(own.route), screens: ordered,
    states: ordered.map((s) => ({ id: s.id, screen: s, label: s === own && !shared ? 'Default' : stateLabel(name, s.name) })),
  };
}

/**
 * The pages, in the order their first screen is listed:
 * [{ id, name, path, screens: [layout screen] (the page's own first), states: [{ id, label, screen }] }].
 * `id` is the page's own screen's.
 */
export function pagesOf(layout) {
  const screens = layout?.screens ?? [];
  const root = screens.map((_, i) => i);
  const find = (i) => (root[i] === i ? i : (root[i] = find(root[i])));
  const join = (a, b) => { const x = find(a), y = find(b); if (x !== y) root[Math.max(x, y)] = Math.min(x, y); };
  const first = new Map();
  screens.forEach((s, i) => {
    for (const key of [`path:${pathOf(s.route)}`, surfaceOf(s)]) {
      if (!key) continue;
      if (first.has(key)) join(first.get(key), i);
      else first.set(key, i);
    }
  });
  const groups = new Map();
  screens.forEach((s, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(s);
  });
  return [...groups.keys()].sort((a, b) => a - b).map((r) => pageOfScreens(groups.get(r)));
}

/** The page a screen is a state of. */
export const pageOf = (pages, screenId) => pages.find((p) => p.screens.some((s) => s.id === screenId)) ?? null;

/**
 * Where a scenario is drawn: one place per state of a page that shows it, in page order, as
 * [{ page, label, screen, col }]. `col` is the column (of `columns`, as Layout lists them) the place opens on: the
 * scenario's own `drawnIn` ("target/state") when the screen is drawn there, else the first column with the screen's
 * own drawing, else the first column that lists the screen, else the first column.
 */
export function scenarioPlaces(pages, columns, scenarioId, drawnIn = null) {
  return pages.flatMap((page) => page.states.filter((x) => x.screen.scenarios?.includes(scenarioId)).map((x) => {
    const own = (c) => (x.screen.states ?? []).find((s) => s.target === c.target && s.state === c.state);
    const col = columns.find((c) => `${c.target}/${c.state}` === drawnIn && own(c))
      ?? columns.find((c) => own(c)?.screen) ?? columns.find(own) ?? columns[0] ?? null;
    return { page, label: page.states.length > 1 ? x.label : null, screen: x.screen.id, col };
  }));
}

/**
 * The page the page list marks. `rows` are the pages on the canvas as [{ id, top }] in any order; `line` is how far
 * down the canvas the view starts. `picked` is the selected frame, { id (its page), top, bottom }, and `view` the part
 * of the canvas a person sees, { top, bottom }, on the same scale. The selected frame's page wins while the frame is
 * whole in view, or fills at least half the view when it is taller than the view, so a jump marks the page it went
 * to even when the view cannot scroll that page to the top. A sliver of the frame does not win; then the lowest page
 * starting above the line is marked, else the first page.
 */
export function markedPage(rows, line, picked = null, view = null) {
  if (picked && view && rows.some((r) => r.id === picked.id)) {
    const whole = picked.top >= view.top - 1 && picked.bottom <= view.bottom + 1;
    const fills = (Math.min(picked.bottom, view.bottom) - Math.max(picked.top, view.top)) * 2 >= view.bottom - view.top;
    if (whole || fills) return picked.id;
  }
  let hit = null;
  for (const r of rows) if (r.top <= line && (!hit || r.top >= hit.top)) hit = r;
  return hit?.id ?? [...rows].sort((a, b) => a.top - b.top)[0]?.id ?? null;
}
