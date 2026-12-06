// The page-size check after the prototype renders (PL-210). The text check (pageSizing, PL-203) reads the styles a
// drawn screen has; what it cannot read is a size a script sets once the page runs. Since PL-211 the demo is built from
// the drawn screens (demoHtml), which drops their script elements but keeps their on… attributes (an img's onerror, the
// body's onload), and the demo runs inline scripts. So a screen with one is shown as the demo shows it, in the headless
// browser Playout already uses for measuring (raster.js measureHtml), with no network and no outside files, and what
// html and body then declare is read back: their own style, and every style rule that matches them.
// One check for drawing, a change and Make a demo.
import { demoHtml, pageSizing } from '../core/autopilot.js';
import { measureHtml } from './raster.js';

// Nothing reaches the network or a file; inline scripts and styles run, as in the canvas's demo frame (APP_POLICY).
const POLICY = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri \'none\'; form-action \'none\'">';

/** Whether anything in a screen runs in the demo: the demo drops script elements, but an on… attribute or a javascript: address still runs. */
export const runsScript = (html) => /<[a-z][^>]*?\son[a-z]+\s*=|javascript:/i.test(String(html).replace(/<!--[\s\S]*?-->/g, ''));

// Runs in the measuring page once every screen's frame has loaded and its timers have had time to fire.
function measure() {
  const PROPS = ['width', 'height', 'overflow-x', 'overflow-y'];
  const report = [...document.querySelectorAll('iframe')].map((frame) => {
    const doc = frame.contentDocument;
    if (!doc?.documentElement) return null;
    const page = [doc.documentElement, doc.body].filter(Boolean);
    const found = new Set();
    const add = (style) => { for (const p of PROPS) if (style?.getPropertyValue(p)) found.add(p.replace(/-[xy]$/, '')); };
    const walk = (rules) => {
      for (const rule of rules) {
        if (rule.selectorText && page.some((el) => { try { return el.matches(rule.selectorText); } catch { return false; } })) add(rule.style);
        if (rule.cssRules) walk(rule.cssRules);
      }
    };
    for (const el of page) add(el.style);
    for (const sheet of doc.styleSheets) { try { walk(sheet.cssRules); } catch { /* unreadable */ } }
    return [...found];
  });
  const pre = document.createElement('pre');
  pre.id = 'report';
  pre.textContent = encodeURIComponent(JSON.stringify(report));
  document.body.append(pre);
}

const SIZES = ['width', 'height', 'overflow'];
const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/**
 * What each screen sets on html and body once the prototype shows it: [{ id, sizing: ['height', …] }] for the screens
 * that set any. A screen with nothing that runs is read as text (pageSizing); the others are rendered, all in one
 * browser. With no browser on this machine, or one that fails, the text reading is all there is.
 */
export async function renderedSizing(screens) {
  const read = screens.map((s) => ({ id: s.id, html: s.html, sizing: pageSizing(s.html) }));
  const live = read.filter((s) => runsScript(s.html));
  if (live.length) {
    const frames = live.map((s) => `<iframe width="402" height="874" srcdoc="${attr(demoHtml([s], { start: s.id, taps: [] }, s.id).replace('<head>', `<head>${POLICY}`))}"></iframe>`).join('');
    const page = `<!doctype html><html><head><meta charset="utf-8">${POLICY}</head><body>${frames}<script>addEventListener('load',()=>setTimeout(${measure},600))</script></body></html>`;
    let found = [];
    try {
      const report = /<pre id="report">([^<]+)<\/pre>/.exec(await measureHtml(page))?.[1];
      found = report ? JSON.parse(decodeURIComponent(report)) : [];
    } catch { /* no browser: the text reading stands */ }
    // A screen's frame shares the measuring page's origin, so its script can rewrite the report: only the names the
    // check reads count (review of PL-210), never words of the screen's own.
    const named = (list) => (Array.isArray(list) ? list.filter((p) => SIZES.includes(p)) : []);
    live.forEach((s, i) => { s.sizing = [...new Set([...s.sizing, ...named(Array.isArray(found) ? found[i] : null)])]; });
  }
  return read.filter((s) => s.sizing.length).map(({ id, sizing }) => ({ id, sizing }));
}

/**
 * A reply's problem for each screen whose prototype sets the page size (PL-210). `path` names where in the reply the
 * screen is; `beyondText` leaves out the screens whose text already shows a size (drawProblems sends those back).
 */
export async function sizeProblems(screens, { path = () => '', beyondText = false } = {}) {
  const list = beyondText ? screens.filter((s) => !pageSizing(s.html).length) : screens;
  return (await renderedSizing(list)).map(({ id, sizing }) => ({
    path: path(id),
    msg: `the prototype sets the page size: screen "${id}" sets ${sizing.join(', ')} on html or body when it runs; the frame sets the screen's size, so remove what sets it (a script, an on… attribute or a style)`,
  }));
}

/** The page sizes a drawing or change reply's screens set once they run (PL-210), beyond what drawProblems reads. */
export const drawnSizeProblems = (value, asked) => sizeProblems(value.screens.filter((s) => asked.some((a) => a.id === s.id)), {
  beyondText: true, path: (id) => `screens[${value.screens.findIndex((s) => s.id === id)}].html`,
});
