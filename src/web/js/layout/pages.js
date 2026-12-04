// The pages of a layout. A layout lists one screen per moment (`/today`, `/today?state=empty`); screens that share a
// path are one page, and each is a state of that page. The page's own state is the one without a query, else the
// first listed. Pure: no DOM, so Node tests import it.

const pathOf = (route) => String(route ?? '').split(/[?#]/)[0] || String(route ?? '');
const hasQuery = (route) => /[?#]/.test(String(route ?? ''));
const words = (text) => String(text ?? '').trim().split(/\s+/).filter(Boolean);
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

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

/**
 * The pages, in the order their first screen is listed:
 * [{ id, name, path, screens: [layout screen] (the page's own first), states: [{ id, label, screen }] }].
 * `id` and `name` are the page's own screen's.
 */
export function pagesOf(layout) {
  const pages = [];
  const byPath = new Map();
  for (const screen of layout?.screens ?? []) {
    const path = pathOf(screen.route);
    let page = byPath.get(path);
    if (!page) {
      page = { path, screens: [] };
      byPath.set(path, page);
      pages.push(page);
    }
    page.screens.push(screen);
  }
  return pages.map(({ path, screens }) => {
    const own = screens.find((s) => !hasQuery(s.route)) ?? screens[0];
    const ordered = [own, ...screens.filter((s) => s !== own)];
    return {
      id: own.id, name: own.name, path, screens: ordered,
      states: ordered.map((s) => ({ id: s.id, screen: s, label: s === own ? 'Default' : stateLabel(own.name, s.name) })),
    };
  });
}

/** The page a screen is a state of. */
export const pageOf = (pages, screenId) => pages.find((p) => p.screens.some((s) => s.id === screenId)) ?? null;
