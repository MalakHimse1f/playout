// PL-371: the workspace bar's step tabs stay tabs whatever Agent activity says. Its title takes only the room the steps
// leave, cut with an ellipsis after a whole word (its full words stay in the control's name and hover title); where
// they cannot be tabs anyway it shows beside their picker as before. In a real browser, with the real activity.js,
// segmented.js and bar/steps-room.js and every stylesheet.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

const root = new URL('../../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const web = (file) => read(`src/web/${file}`);

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const moduleUrl = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;

/** activity.js with its store, its api and the Backlog's follower stood in; ui.js, progress.js and the model real. */
function activity() {
  const ui = moduleUrl(web('js/ui.js'));
  const state = moduleUrl(`
    const subs = new Set();
    export const getState = () => window.__state;
    export const select = (pick, fn) => { const s = { pick, fn }; subs.add(s); fn(pick(window.__state)); return () => subs.delete(s); };
    window.__set = (next) => { Object.assign(window.__state, next); subs.forEach((s) => s.fn(s.pick(window.__state))); };
    export const actions = { loadActivity() {}, clearJob() {}, stopJob() {}, async stopActivity() {}, async run() {} };`);
  const map = {
    './activity-model.js': moduleUrl(web('js/activity-model.js')), './state.js': state, './ui.js': ui,
    './backlog/progress.js': moduleUrl(web('js/backlog/progress.js')),
    './backlog/follow.js': moduleUrl('export const followed = () => null; export const watch = () => () => {}; export const startJob = async () => {};'),
    './api.js': moduleUrl('export const api = {}; export const request = async () => ({});'),
    './backlog/model.js': moduleUrl('export const featureKey = (title) => String(title).slice(0, 2).toUpperCase();'),
  };
  let code = web('js/activity.js');
  for (const [from, to] of Object.entries(map)) code = code.replaceAll(`'${from}'`, `'${to}'`);
  assert.doesNotMatch(code, /from '\.\.?\//, 'every import of activity.js is stood in or real');
  return moduleUrl(code);
}

function segmented() {
  const ui = moduleUrl(web('js/ui.js'));
  const controls = moduleUrl(web('js/controls.js').replace('./ui.js', ui));
  return moduleUrl(web('js/segmented.js').replace('./ui.js', ui).replace('./controls.js', controls));
}

const room = () => moduleUrl(web('js/bar/steps-room.js'));

function styles() {
  const hrefs = [...web('index.html').matchAll(/<link rel="stylesheet" href="\/([^"]+)"/g)].map((m) => m[1].replace(/^web\//, 'src/web/'));
  return hrefs.map((href) => read(href)).join('\n');
}

/** The workspace bar as frame.js, its tools and chrome.js's po-tools build it for a feature with no running total. */
const BAR = `<div class="app" id="app"><div class="view ws"><header class="top">
  <div class="top-l"><button class="icon-btn left-btn">=</button><a class="brand" href="#"><svg></svg><span>Playout</span></a>
    <nav class="crumb"><i></i><a href="#">Pennywise budgeting</a><i></i><b>Onboarding that explains envelopes</b></nav></div>
  <div class="top-c"><nav class="steps" aria-label="Steps"><i class="step-ind"></i>${['Brief', 'Research', 'Decide', 'Scope', 'Layout', 'Spec', 'Backlog'].map((s, i) => `<button class="step${i === 1 ? ' on' : ''}" type="button" aria-current="${i === 1 ? 'step' : 'false'}">${s}<i class="mk" data-s="empty"></i></button>`).join('')}</nav></div>
  <div class="top-r">
    <button class="bud fb-total" type="button" hidden></button>
    <button class="btn sm fb-btn" type="button"><svg></svg><span class="fb-label">Team rules</span></button>
    <button class="btn sm fb-btn fm-toggle" type="button"><svg></svg><span class="fb-label">Flow</span></button>
    <button class="btn sm fb-btn" type="button"><svg></svg><span class="fb-label">Log</span></button>
    <button class="icon-btn fb-more" type="button">…</button>
    <po-tools></po-tools>
    <button class="seat" type="button"><i>LF</i><b>P</b></button>
  </div></header><div class="shell"></div></div></div>`;

const LONG = 'Waiting for people to answer three questions about envelopes';

async function inBrowser(t, width, script) {
  const dir = tempDir(t);
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${styles()}</style>
      ${BAR}
      <output>Waiting</output>
      <script>
        const report = (error) => { window.__failed = error; document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(String(event.reason?.message ?? event.reason)));
        window.__state = {
          me: { name: 'Lane', seat: 'product', owner: true },
          project: { id: 'pennywise', name: 'Pennywise budgeting' },
          feature: { id: 'onboarding', record: { title: 'Onboarding that explains envelopes', stage: {} } },
          job: null, activity: [],
        };
      </script>
      <script type="module">
        import { activityButton } from ${JSON.stringify(activity())};
        import { installSegmentedControls } from ${JSON.stringify(segmented())};
        import { giveStepsRoom } from ${JSON.stringify(room())};
        const settle = (ms = 300) => new Promise((resolve) => { setTimeout(resolve, ms); });
        const shown = (el) => Boolean(el) && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
        const hit = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); };
        const inside = (el) => { const r = el.getBoundingClientRect(); return r.left >= -0.5 && r.right <= innerWidth + 0.5 && r.top >= -0.5 && r.bottom <= innerHeight + 0.5; };
        const waiting = (label) => {
          const started = new Date(Date.now() - 12_000).toISOString();
          window.__set({ activity: [{ id: 'j1', label, project: 'pennywise', feature: 'onboarding', kind: 'autopilot', state: 'running', started, open: '/p/pennywise/f/onboarding/brief' }] });
        };
        /** What the eye reads of a title cut with an ellipsis: the longest start of its words that fits with the dots. */
        const seen = (title) => {
          const text = title.textContent;
          if (title.scrollWidth <= title.clientWidth + 0.5) return text;
          const probe = title.cloneNode(true);
          Object.assign(probe.style, { position: 'absolute', visibility: 'hidden', maxWidth: 'none', width: 'auto' });
          title.parentElement.append(probe);
          let n = 0;
          for (let i = 1; i <= text.length; i++) {
            probe.textContent = text.slice(0, i) + '…';
            if (probe.getBoundingClientRect().width <= title.clientWidth + 0.5) n = i;
          }
          probe.remove();
          return text.slice(0, n) + '…';
        };
        /** Whether the steps are tabs, what the control shows, and whether every control on the bar is whole. */
        const bar = () => {
          const steps = document.querySelector('.steps');
          const btn = document.querySelector('.act-btn');
          const title = btn.querySelector('.act-bt');
          const controls = [...document.querySelectorAll('.top-l > *, .top-c .steps, .top-r > *, po-tools > *')].filter(shown).filter((el) => el.tagName !== 'PO-TOOLS');
          const tabs = [...steps.querySelectorAll('.step')];
          return {
            tabs: !steps.classList.contains('seg-compact') && tabs.every((tab) => shown(tab) && inside(tab) && hit(tab)),
            picker: shown(steps.querySelector('.seg-pick')),
            title: shown(title) && title.getBoundingClientRect().width > 0 ? title.textContent : null,
            titleWidth: shown(title) ? Math.round(title.getBoundingClientRect().width) : 0,
            cut: shown(title) && title.scrollWidth > title.clientWidth + 0.5 && getComputedStyle(title).textOverflow === 'ellipsis',
            shows: shown(title) ? seen(title) : null,
            time: shown(btn.querySelector('.act-bc')) ? btn.querySelector('.act-bc').textContent : null,
            label: btn.getAttribute('aria-label'), hover: btn.title,
            whole: controls.filter((el) => !(inside(el) && hit(el))).map((el) => el.className || el.tagName),
            scroll: document.querySelector('.top').scrollWidth <= document.querySelector('.top').clientWidth + 1,
          };
        };
        try {
          installSegmentedControls();
          document.querySelector('po-tools').append(activityButton([]),
            Object.assign(document.createElement('button'), { className: 'btn sm quiet ak-btn', type: 'button', innerHTML: '<svg></svg><span>Ask</span><kbd>/</kbd>' }),
            Object.assign(document.createElement('button'), { className: 'btn sm quiet sh-btn', type: 'button', innerHTML: '<svg></svg><span>Share</span>' }));
          giveStepsRoom(document.querySelector('.top'));
          await settle();
          const out = await (${script})({ bar, settle, waiting });
          document.querySelector('output').textContent = JSON.stringify(window.__failed ? { error: window.__failed } : out);
        } catch (error) { report(error.stack); }
      </script>`,
  });
  // Over DevTools, not --dump-dom: the bar fits itself on ResizeObserver, which only fires on a drawn frame.
  const profile = path.join(dir, 'browser');
  const child = spawn(browser, ['--headless=new', '--remote-debugging-port=0', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--hide-scrollbars', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });
  const exited = new Promise((resolve) => { child.once('exit', resolve); });
  let text;
  try {
    let port;
    for (let i = 0; i < 300 && !port; i++) {
      try { port = Number(readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)[0]); } catch { await sleep(50); }
    }
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const ws = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let next = 0;
    const waiting = new Map();
    ws.onmessage = (event) => { const msg = JSON.parse(String(event.data)); waiting.get(msg.id)?.(msg.result); waiting.delete(msg.id); };
    const send = (method, params = {}) => new Promise((resolve) => { waiting.set(++next, resolve); ws.send(JSON.stringify({ id: next, method, params })); });
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: pathToFileURL(path.join(dir, 'page.html')).href });
    for (let i = 0; i < 400 && (!text || text === 'Waiting'); i++) {
      await sleep(50);
      text = (await send('Runtime.evaluate', { expression: "document.querySelector('output')?.textContent", returnByValue: true }))?.result?.value;
    }
    ws.close();
  } finally {
    child.kill();
    await exited;
  }
  const result = JSON.parse(text);
  assert.equal(result.error, undefined, result.error);
  return result;
}

/** Idle, then Waiting for people, then a longer label, then a short one: the bar at each. */
const SCRIPT = `async ({ bar, settle, waiting }) => {
  const idle = bar();
  waiting('Waiting for people'); await settle();
  const people = bar();
  waiting(${JSON.stringify(LONG)}); await settle();
  const long = bar();
  waiting('Ground'); await settle();
  const short = bar();
  return { idle, people, long, short };
}`;

const whole = (out) => {
  for (const [name, at] of Object.entries(out)) {
    if (at.shows?.endsWith('…')) { // a cut title shows whole words, never a few letters of one
      const kept = at.shows.slice(0, -1).trimEnd();
      assert.ok(kept && at.title.startsWith(kept) && at.title[kept.length] === ' ', `${name}: "${at.shows}" ends after a whole word of "${at.title}"`);
    }
    assert.deepEqual(at.whole, [], `${name}: every control on the bar whole and on screen`);
    assert.ok(at.scroll, `${name}: the bar does not scroll`);
  }
};

test('at 1440px the steps stay tabs whatever Agent activity says; its title is cut, its words kept for screen readers and hover', { skip }, async (t) => {
  const out = await inBrowser(t, 1440, SCRIPT);
  whole(out);
  for (const [name, at] of Object.entries(out)) {
    assert.ok(at.tabs, `${name}: the steps are tabs, ${JSON.stringify(at)}`);
    assert.equal(at.picker, false, `${name}: not folded into the picker`);
  }
  assert.equal(out.idle.title, null, 'idle: no title');
  assert.equal(out.people.title, 'Waiting for people', 'the title shows');
  assert.equal(out.people.time, '12s');
  assert.ok(out.long.cut, 'a longer title is cut with an ellipsis');
  assert.ok(out.long.titleWidth >= 40, `and still shows a few words (${out.long.titleWidth}px)`);
  for (const [at, words] of [[out.people, 'Waiting for people'], [out.long, LONG]]) {
    assert.match(at.label, new RegExp(`^Agent activity: ${words};`), 'a screen reader hears the whole title');
    assert.match(at.hover, new RegExp(`^Agent activity: ${words};`), 'and hovering shows it');
  }
  assert.equal(out.short.title, 'Ground', 'a short title shows whole');
});

test('a new title in the same cut room is cut after a whole word of its own', { skip }, async (t) => {
  const out = await inBrowser(t, 1440, `async ({ bar, settle, waiting }) => {
    waiting('Waiting for people'); await settle();
    const people = bar();
    waiting('Reading three envelope apps'); await settle();
    const reading = bar();
    return { people, reading };
  }`);
  whole(out);
  assert.ok(out.reading.tabs && out.reading.cut, JSON.stringify(out.reading));
  assert.match(out.reading.shows, /^Reading\b.*…$/, 'it shows its first words');
});

test('with room beside the tabs for one word and a bit, the title shows that word, not a few letters of the next', { skip }, async (t) => {
  const out = await inBrowser(t, 1440, `async ({ bar, settle, waiting }) => {
    // The bar narrowed until 100px is left beside the tabs: about "Waiting fo" and the time.
    const slack = document.querySelector('.top-c').getBoundingClientRect().width - document.querySelector('.steps').getBoundingClientRect().width;
    document.querySelector('.app').style.width = (innerWidth - slack + 100) + 'px'; await settle();
    waiting('Waiting for people'); await settle();
    return { people: bar() };
  }`);
  whole(out);
  assert.ok(out.people.tabs, JSON.stringify(out));
  assert.equal(out.people.shows, 'Waiting…');
  assert.equal(out.people.time, '12s');
});

test('with too little room beside the tabs the title and time give way to the spinner, the words kept; the tabs stay', { skip }, async (t) => {
  const out = await inBrowser(t, 1440, `async ({ bar, settle, waiting }) => {
    // The bar narrowed until 20px is left beside the tabs.
    const slack = document.querySelector('.top-c').getBoundingClientRect().width - document.querySelector('.steps').getBoundingClientRect().width;
    document.querySelector('.app').style.width = (innerWidth - slack + 20) + 'px'; await settle();
    const idle = bar();
    waiting('Waiting for people'); await settle();
    const people = bar();
    return { idle, people };
  }`);
  whole(out);
  assert.ok(out.idle.tabs && out.people.tabs, JSON.stringify(out));
  assert.equal(out.people.title, null, 'no room for the title: it gives way');
  assert.equal(out.people.time, null, 'with its time');
  assert.match(out.people.label, /^Agent activity: Waiting for people;/);
});

test('at 1280px, where the steps are in their picker even with no title, the title still shows beside it', { skip }, async (t) => {
  const out = await inBrowser(t, 1280, SCRIPT);
  whole(out);
  for (const [name, at] of Object.entries(out)) assert.ok(at.picker && !at.tabs, `${name}: the steps are in their picker`);
  assert.ok(out.long.title && out.long.cut, 'the title shows, cut at the bar\'s cap');
  assert.equal(out.short.title, 'Ground');
});

test('at 800px the steps stay tabs whatever the title says, and it shows cut at the bar\'s cap', { skip }, async (t) => {
  const out = await inBrowser(t, 800, SCRIPT);
  whole(out);
  for (const [name, at] of Object.entries(out)) assert.ok(at.tabs && !at.picker, `${name}: the steps are tabs`);
  assert.ok(out.long.title && out.long.cut, 'the title shows, cut');
  assert.equal(out.short.title, 'Ground');
});

test('at 360px the steps are in their picker and the title gives way to the spinner', { skip }, async (t) => {
  const out = await inBrowser(t, 360, SCRIPT);
  whole(out);
  for (const [name, at] of Object.entries(out)) {
    assert.ok(at.picker && !at.tabs, `${name}: the steps are in their picker`);
    assert.equal(at.title, null, `${name}: no title`);
  }
  assert.match(out.long.label, /Waiting for people to answer/, 'its name still says it');
});
