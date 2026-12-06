// PL-229: Agent activity is one control. The top bar's activity button is the status line (the job strip is gone),
// its popover holds everything the strip had, nothing is clipped at any width, and the PL-216 loose ends are closed.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { activityRow } from '../../src/server/activity.js';
import { headline, rowWords, stopRoute, unseen } from '../../src/web/js/activity-model.js';
import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

const root = new URL('../../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const web = (file) => read(`src/web/${file}`);
const NOW = Date.parse('2026-12-05T12:00:00Z');
const at = (minutes) => new Date(NOW - minutes * 60_000).toISOString();
const row = (id, state, startedAgo, endedAgo, more = {}) => ({ id, label: id, state, started: at(startedAgo), ...(endedAgo === null ? {} : { ended: at(endedAgo) }), ...more });

test('the control names the job that matters here: the open feature\'s job first, then its feature, its project, the oldest', () => {
  const rows = [
    row('elsewhere', 'running', 9, null, { project: 'b', feature: 'x' }),
    row('project', 'running', 5, null, { project: 'a', feature: 'y' }),
    row('feature', 'running', 2, null, { project: 'a', feature: 'f' }),
    row('ended', 'failed', 20, 1, { project: 'a', feature: 'f' }),
  ];
  assert.deepEqual(headline(rows, { project: 'a', feature: 'f', job: 'ended' }), { row: rows[3], count: 3 }, 'the open feature\'s own job, even ended');
  const done = [...rows.slice(0, 3), row('ended', 'done', 20, 1, { project: 'a', feature: 'f' })];
  assert.equal(headline(done, { project: 'a', feature: 'f', job: 'ended' }).row.id, 'feature', 'a job done here gives way to one that runs');
  assert.equal(headline(done.slice(3), { project: 'a', feature: 'f', job: 'ended' }).row.id, 'ended', 'and says it is done while none runs');
  assert.equal(headline(rows, { project: 'a', feature: 'f' }).row.id, 'feature');
  assert.equal(headline(rows, { project: 'a' }).row.id, 'project');
  assert.equal(headline(rows, {}).row.id, 'elsewhere', 'the oldest running anywhere');
  assert.deepEqual(headline([row('done', 'done', 9, 2)], {}), { row: null, count: 0 }, 'idle: nothing to name');
  assert.deepEqual(headline(undefined, {}), { row: null, count: 0 });
});

test('a running row never says Starting: it names its agent, or that it is working', () => {
  assert.equal(rowWords(row('a', 'running', 1, null, { agent: 'claude opus high' }), NOW).doing, 'Working with claude opus high');
  assert.equal(rowWords(row('a', 'running', 1, null), NOW).doing, 'Working');
  assert.equal(rowWords(row('a', 'running', 1, null, { step: 'Reading reviews', agent: 'x' }), NOW).doing, 'Reading reviews');
});

test('the dot leaves out endings I watched on their own page', () => {
  const rows = [row('watched', 'done', 9, 1), row('missed', 'failed', 9, 1)];
  assert.deepEqual(unseen(rows, at(5), ['watched']).map((r) => r.id), ['missed']);
  assert.deepEqual(unseen(rows, at(5)).map((r) => r.id), ['watched', 'missed']);
});

test('Stop on a phone build goes to the build\'s own stop, confirmed; any other job to its job', () => {
  assert.deepEqual(stopRoute({ id: 'backlog-build-20261205-1', kind: 'backlog-build' }), { url: '/api/builds/20261205-1/stop', body: { confirm: true } });
  assert.deepEqual(stopRoute({ id: 'ab12', kind: 'run' }), { url: '/api/jobs/ab12/stop', body: {} });
  assert.deepEqual(stopRoute({ id: 'a/b', kind: 'ask' }), { url: '/api/jobs/a%2Fb/stop', body: {} });
  assert.match(web('js/state.js'), /stopRoute\(\(state\.activity/, 'the panel\'s Stop goes where stopRoute says');
});

test('the job strip is gone: the feature page has no second status line, and its rules and code are deleted', () => {
  const frame = web('js/frame.js');
  assert.doesNotMatch(frame, /jobStrip|jobwrap|job-l|job-bar/);
  const app = web('css/app.css');
  for (const rule of [/^\.job \{/m, /^\.job-t\b/m, /^\.job-l\b/m, /^\.job-n\b/m, /^\.job-bar\b/m, /:has\(\.job\)/]) assert.doesNotMatch(app, rule, String(rule));
  assert.doesNotMatch(web('css/bar.css'), /:has\(\.job\)/);
  // What the strip did lives in the popover now: moved, not rewritten.
  const panel = web('js/activity.js');
  for (const used of [/actions\.stopJob\(\)/, /actions\.clearJob\(\)/, /canRunAgain\(/, /runAgainRequest\(/, /sameBuild\(/, /stripWords\(/]) assert.match(panel, used, String(used));
});

test('one working sign: Ask\'s Sending, and backlog rows and timeline bars in flight, use the shared spinner only', () => {
  assert.match(web('js/ask.js'), /entry\.state === 'sending'\) body = h\('p\.ak-wait', spinner\(\), 'Sending'\)/);
  for (const file of ['js/ask.js', 'css/settings.css', 'css/assist.css']) assert.doesNotMatch(web(file), /su-pulse/, file);
  const backlog = web('css/backlog.css');
  assert.doesNotMatch(backlog, /\.bl-r\[data-state="inflight"\] \{[^}]*animation/);
  assert.doesNotMatch(backlog, /\.bl-bar\[data-state="inflight"\]::before/);
  const shared = /([^{}]*)\{[^{}]*animation: spin \.8s linear infinite; \}\n\/\* end of the working sign \*\//.exec(web('css/app.css'));
  assert.ok(shared[1].includes('.bl-bar[data-state="inflight"] .bl-bar-t::before'), 'a timeline bar in flight shows the spinner');
});

// ---------- in a real browser: the real activity.js and every stylesheet, with a stand-in store ----------

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const moduleUrl = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;

/** activity.js with its store, its api and the Backlog's follower stood in; ui.js, progress.js and the model real. */
function modules() {
  const ui = moduleUrl(web('js/ui.js'));
  const model = moduleUrl(web('js/activity-model.js'));
  const progress = moduleUrl(web('js/backlog/progress.js'));
  const state = moduleUrl(`
    const subs = new Set();
    export const getState = () => window.__state;
    export const select = (pick, fn) => { const s = { pick, fn }; subs.add(s); fn(pick(window.__state)); return () => subs.delete(s); };
    window.__set = (next) => { Object.assign(window.__state, next); subs.forEach((s) => s.fn(s.pick(window.__state))); };
    export const actions = {
      loadActivity() {}, clearJob() { window.__calls.push('clearJob'); }, stopJob() { window.__calls.push('stopJob'); },
      async stopActivity(id) { window.__calls.push('stopActivity:' + id); }, async run() {},
    };`);
  const follow = moduleUrl('export const followed = () => null; export const watch = () => () => {}; export const startJob = async () => {};');
  const api = moduleUrl('export const api = {}; export const request = async () => ({});');
  const backlogModel = moduleUrl('export const featureKey = (title) => String(title).slice(0, 2).toUpperCase();');
  const map = { './activity-model.js': model, './state.js': state, './ui.js': ui, './backlog/progress.js': progress, './backlog/follow.js': follow, './api.js': api, './backlog/model.js': backlogModel };
  let code = web('js/activity.js');
  for (const [from, to] of Object.entries(map)) code = code.replaceAll(`'${from}'`, `'${to}'`);
  assert.doesNotMatch(code, /from '\.\.?\//, 'every import of activity.js is stood in or real');
  return moduleUrl(code);
}

/** The app's segmented controls (segmented.js): the steps turn into a picker when the bar runs out of room. */
function segmented() {
  const ui = moduleUrl(web('js/ui.js'));
  const controls = moduleUrl(web('js/controls.js').replace('./ui.js', ui));
  return moduleUrl(web('js/segmented.js').replace('./ui.js', ui).replace('./controls.js', controls));
}

/** Every stylesheet the app loads, in its order. */
function styles() {
  const hrefs = [...web('index.html').matchAll(/<link rel="stylesheet" href="\/([^"]+)"/g)].map((m) => m[1].replace(/^web\//, 'src/web/'));
  return hrefs.map((href) => read(href)).join('\n');
}

/** The workspace's top bar as frame.js and its tools build it, with the real activity control in place. */
const BAR = `<div class="app" id="app"><div class="view ws"><header class="top">
  <div class="top-l"><button class="icon-btn left-btn">=</button><a class="brand" href="#"><svg></svg><span>Playout</span></a>
    <nav class="crumb"><i></i><a href="#">Pennywise budgeting</a><i></i><b>Onboarding that explains envelopes</b></nav></div>
  <div class="top-c"><nav class="steps">${['Brief', 'Research', 'Decide', 'Scope', 'Layout', 'Spec', 'Backlog'].map((s, i) => `<button class="step${i === 1 ? ' on' : ''}" type="button">${s}<i class="mk" data-s="empty"></i></button>`).join('')}</nav></div>
  <div class="top-r">
    <button class="bud fb-total" type="button"><span class="bud-n">2.4 days</span><span class="bud-m"><i></i></span><em>of 3</em></button>
    <button class="btn sm fb-btn" type="button"><svg></svg><span class="fb-label">Team rules</span></button>
    <button class="btn sm fb-btn" type="button"><svg></svg><span class="fb-label">Flow</span></button>
    <button class="btn sm fb-btn" type="button"><svg></svg><span class="fb-label">Log</span></button>
    <button class="icon-btn fb-more" type="button">…</button>
    <button class="icon-btn br-btn" type="button">B</button>
    <po-tools></po-tools>
    <button class="pres" type="button" hidden></button>
    <button class="seat" type="button"><i>LF</i><b>P</b></button>
  </div></header><div class="shell"></div></div></div>`;

const STATE = (started) => ({
  me: { name: 'Lane', seat: 'product', owner: true },
  project: { id: 'pennywise', name: 'Pennywise budgeting' },
  feature: { id: 'onboarding', record: { title: 'Onboarding that explains envelopes', stage: {} } },
  job: { id: 'j1', kind: 'autopilot', state: 'running', started, line: 'Reading App Store reviews for YNAB, Monarch Money and Copilot', provider: 'claude', model: 'opus', request: {} },
  activity: [
    { id: 'j1', label: 'Drawing concepts', project: 'pennywise', projectName: 'Pennywise budgeting', feature: 'onboarding', kind: 'autopilot', state: 'running', step: 'Reading App Store reviews for YNAB, Monarch Money and Copilot', started, stoppable: true, open: '/p/pennywise/f/onboarding/concepts' },
    { id: 'backlog-build-1', label: 'Building SS-001: A rather long item title that goes on and on', project: 'pennywise', projectName: 'Pennywise budgeting', feature: null, kind: 'backlog-build', state: 'running', step: null, agent: 'claude opus high', started, stoppable: true, open: '/p/pennywise' },
    { id: 'f1', label: 'Researching the refactor', project: 'pennywise', feature: 'other', kind: 'refactor', state: 'failed', started, ended: started, error: 'The agent is not signed in.', open: '/p/pennywise/f/other/refactor' },
  ],
});

async function inBrowser(t, width, height, script) {
  const dir = tempDir(t);
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${styles()}</style>
      ${BAR}
      <output>Waiting</output>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(String(event.reason?.message ?? event.reason)));
        requestAnimationFrame = (callback) => setTimeout(callback, 16);
        cancelAnimationFrame = clearTimeout;
        window.__calls = [];
        window.__state = ${JSON.stringify(STATE(new Date(Date.now() - 185_000).toISOString()))};
        window.__state.job.started = window.__state.activity[0].started = window.__state.activity[1].started = new Date(Date.now() - 185000).toISOString();
      </script>
      <script type="module">
        import { activityButton, openActivity } from ${JSON.stringify(modules())};
        window.__activity = { activityButton, openActivity };
        import { installSegmentedControls } from ${JSON.stringify(segmented())};
        const settle = (ms = 300) => new Promise((resolve) => { setTimeout(resolve, ms); });
        const hit = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); };
        const inside = (el, box) => { const r = el.getBoundingClientRect(); return r.left >= box.left - 0.5 && r.right <= box.right + 0.5 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5; };
        const shown = (el) => Boolean(el) && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
        const view = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
        /** Every control on the bar is whole, on screen, not covered and clear of the next one. */
        const bar = () => {
          const controls = [...document.querySelectorAll('.top-l > *, .top-c .steps, .top-r > *, po-tools > *')].filter(shown);
          const whole = controls.filter((el) => !(inside(el, view) && hit(el))).map((el) => el.className || el.tagName);
          const boxes = [...document.querySelectorAll('.top-r > *, po-tools > *')].filter(shown).filter((el) => el.tagName !== 'PO-TOOLS').map((el) => el.getBoundingClientRect()).sort((a, b) => a.left - b.left);
          const overlaps = boxes.slice(1).filter((b, i) => b.left < boxes[i].right - 0.5).length;
          const btn = document.querySelector('.act-btn');
          const title = btn.querySelector('.act-bt');
          return {
            whole, overlaps, scroll: document.querySelector('.top').scrollWidth <= document.querySelector('.top').clientWidth + 1,
            controls: document.querySelectorAll('.act-btn').length + document.querySelectorAll('.job, .jobwrap').length,
            spinner: shown(btn.querySelector('.wk-spin')), count: shown(btn.querySelector('.act-n')) ? btn.querySelector('.act-n').textContent : null,
            title: shown(title) && title.getBoundingClientRect().width > 0 ? title.textContent : null,
            cut: shown(title) && title.scrollWidth > title.clientWidth && getComputedStyle(title).textOverflow === 'ellipsis',
            time: shown(btn.querySelector('.act-bc')) ? btn.querySelector('.act-bc').textContent : null,
          };
        };
        /** Every row's buttons are whole inside the panel and on screen. */
        const panel = () => {
          const pop = document.querySelector('.act-pop');
          if (!pop) return null;
          const box = pop.getBoundingClientRect();
          const rows = [...pop.querySelectorAll('.act-row')].map((r) => {
            r.scrollIntoView({ block: 'nearest' });
            const buttons = [...r.querySelectorAll('.act-b .btn')].filter(shown);
            return {
              buttons: buttons.map((b) => b.textContent.trim()),
              whole: buttons.every((b) => inside(b, pop.getBoundingClientRect()) && inside(b, view) && hit(b)),
              text: r.textContent,
            };
          });
          return { rows, onScreen: inside(pop, view), width: Math.round(box.width) };
        };
        try {
          installSegmentedControls();
          document.querySelector('po-tools').append(activityButton([]));
          await settle();
          const out = await (${script})({ bar, panel, settle, hit });
          document.querySelector('output').textContent = JSON.stringify(out);
        } catch (error) { report(error.stack); }
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', `--window-size=${width},${height}`, '--virtual-time-budget=4000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 60_000, maxBuffer: 64 * 1024 * 1024 });
  const text = stdout.match(/<output>([^<]*)<\/output>/)?.[1];
  const result = JSON.parse(text.replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>'));
  assert.equal(result.error, undefined, result.error);
  return result;
}

test('on a wide bar the one control shows the spinner, the job\'s title cut with an ellipsis, its time and the count', { skip }, async (t) => {
  const out = await inBrowser(t, 1440, 900, `async ({ bar, settle }) => {
    const app = document.querySelector('.app');
    const wide = bar();
    app.style.width = '1024px'; await settle(100);
    const mid = bar();
    window.__set({ activity: window.__state.activity.slice(0, 1) }); await settle(100);
    const one = bar();
    window.__set({ job: null, activity: [] }); await settle(100);
    const idle = bar();
    return { wide, mid, one, idle };
  }`);
  for (const [name, at] of Object.entries(out)) {
    assert.deepEqual(at.whole, [], `${name}: every control whole and on screen`);
    assert.equal(at.overlaps, 0, name);
    assert.ok(at.scroll, name);
    assert.equal(at.controls, 1, `${name}: one control, no strip`);
  }
  assert.ok(out.wide.spinner && out.wide.title && out.wide.time, JSON.stringify(out.wide));
  assert.match(out.wide.time, /^3m 0\ds$/);
  assert.equal(out.wide.count, '2', 'two agents work');
  assert.ok(out.mid.title && out.mid.spinner, JSON.stringify(out.mid));
  assert.equal(out.one.count, null, 'one job: its title says it, no count');
  assert.ok(out.one.title);
  assert.deepEqual([out.idle.spinner, out.idle.title, out.idle.count, out.idle.time], [false, null, null, null], 'idle: a quiet icon');
});

for (const width of [800, 600, 360, 320]) {
  test(`at ${width}px nothing on the bar or in the panel is clipped, and Stop and Open are whole`, { skip }, async (t) => {
    const out = await inBrowser(t, width, 800, `async ({ bar, panel, settle }) => {
      const before = bar();
      document.querySelector('.act-btn').click(); await settle();
      const open = panel();
      window.dispatchEvent(new Event('resize')); await settle();
      const resized = panel();
      return { before, open, resized };
    }`);
    assert.deepEqual(out.before.whole, [], 'every control on the bar whole and on screen');
    assert.equal(out.before.overlaps, 0);
    assert.ok(out.before.scroll);
    assert.equal(out.before.controls, 1);
    assert.ok(out.before.spinner, 'the spinner shows');
    assert.equal(out.before.count, '2', 'with the count');
    if (width <= 600) assert.equal(out.before.title, null, 'the title gave way');
    assert.ok(out.open, 'the panel opened');
    assert.ok(out.open.onScreen);
    const [here, build, failed] = out.open.rows;
    assert.deepEqual(here.buttons, ['Stop', 'Open'], 'the open feature\'s run: Stop and Open');
    assert.match(here.text, /Reading App Store reviews/, 'its live line');
    assert.doesNotMatch(here.text, /Starting/, 'an autopilot with no worker yet says the server step, not Starting');
    assert.match(here.text, /3m 0\ds/, 'its time');
    assert.deepEqual(build.buttons, ['Stop', 'Open'], 'a phone build can be stopped by its owner');
    assert.match(build.text, /Working with claude opus high/);
    assert.deepEqual(failed.buttons, ['Dismiss', 'Open']);
    assert.match(failed.text, /The agent is not signed in\./, 'why it failed');
    for (const r of out.open.rows) assert.ok(r.whole, `${r.buttons.join(', ')} whole in ${JSON.stringify(r.text)}`);
    assert.ok(out.resized, 'a resize (the address bar) leaves the panel open');
    assert.ok(out.resized.onScreen);
  });
}

test('the open feature\'s failed run says why and offers Run again; Dismiss forgets it; Stop on it is the strip\'s Stop', { skip }, async (t) => {
  const out = await inBrowser(t, 1024, 800, `async ({ panel, settle }) => {
    document.querySelector('.act-btn').click(); await settle();
    document.querySelector('.act-row .act-b .btn').click(); await settle(50);
    const stopped = [...window.__calls];
    const ended = new Date().toISOString();
    window.__set({
      job: { ...window.__state.job, kind: 'run', stage: 'research', plan: ['research'], state: 'failed', ended, error: 'not signed in', request: { stage: 'research' } },
      activity: window.__state.activity.map((r) => r.id === 'j1' ? { ...r, state: 'failed', ended, error: 'not signed in', stoppable: undefined } : r),
    });
    await settle();
    const failed = panel().rows.find((r) => /Not signed in/.test(r.text));
    const button = document.querySelector('.act-btn');
    const bar = { title: button.querySelector('.act-bt')?.textContent, dot: !button.querySelector('.act-dot').hidden };
    [...document.querySelectorAll('.act-row.here .btn')].find((b) => b.textContent === 'Dismiss' && !b.hidden).click(); await settle(50);
    return { stopped, failed, bar, calls: window.__calls };
  }`);
  assert.deepEqual(out.stopped, ['stopJob'], 'the run on screen stops as the strip stopped it');
  assert.ok(out.failed, 'the failed run is listed with its reason');
  assert.deepEqual(out.failed.buttons, ['Run again', 'Dismiss', 'Open']);
  assert.equal(out.bar.title, 'Research failed', 'the control says so');
  assert.equal(out.bar.dot, false, 'an ending watched on its own page lights no dot');
  assert.ok(out.calls.includes('clearJob'), 'Dismiss forgets the job as the strip did');
});

test('the owner\'s Stop on a phone build is offered; a visitor sees no Stop', { skip }, async (t) => {
  const out = await inBrowser(t, 1024, 800, `async ({ panel, settle }) => {
    document.querySelector('.act-btn').click(); await settle();
    const owner = panel().rows[1].buttons;
    [...document.querySelectorAll('.act-row')][1].querySelector('.btn').click(); await settle(50);
    document.querySelector('.act-btn').click(); await settle();
    window.__set({ me: { name: 'Sam', seat: 'engineering', owner: false } });
    document.querySelector('.act-btn').click(); await settle();
    return { owner, visitor: panel().rows[1].buttons, calls: window.__calls };
  }`);
  assert.deepEqual(out.owner, ['Stop', 'Open']);
  assert.ok(out.calls.includes('stopActivity:backlog-build-1'));
  assert.deepEqual(out.visitor, ['Open']);
});

test('the control\'s name holds still while its time ticks, so a screen reader does not re-read it every second', { skip }, async (t) => {
  const out = await inBrowser(t, 1440, 900, `async ({ settle }) => {
    const btn = document.querySelector('.act-btn');
    btn.focus();
    const before = { label: btn.getAttribute('aria-label'), title: btn.title, time: btn.querySelector('.act-bc').textContent };
    await settle(2100);
    const after = { label: btn.getAttribute('aria-label'), title: btn.title, time: btn.querySelector('.act-bc').textContent };
    return { before, after };
  }`);
  assert.notEqual(out.before.time, out.after.time, 'the time on screen ticks');
  assert.equal(out.after.label, out.before.label, 'the accessible name does not change with the clock');
  assert.equal(out.after.title, out.before.title, 'nor does its tooltip');
  assert.match(out.before.label, /^Agent activity: [^,;]+; 2 working$/);
});

// ---------- PL-238: the control says whether its panel is open ----------

test('a screen reader hears the panel state: opened with the keyboard it reports expanded, after Escape collapsed', { skip }, async (t) => {
  const out = await inBrowser(t, 1440, 900, `async ({ settle }) => {
    const btn = document.querySelector('.act-btn');
    const state = () => ({
      expanded: btn.getAttribute('aria-expanded'),
      controls: btn.getAttribute('aria-controls'),
      panel: Boolean(document.querySelector('.act-pop:not(.out)')),
      points: Boolean(btn.getAttribute('aria-controls')) && document.getElementById(btn.getAttribute('aria-controls')) === document.querySelector('.act-pop:not(.out)'),
    });
    const closed = state();
    btn.focus();
    btn.click(); // Enter or Space on a focused button is its click
    await settle();
    const opened = state();
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    return { closed, opened, escaped: state(), focus: document.activeElement === btn };
  }`);
  assert.deepEqual(out.closed, { expanded: 'false', controls: null, panel: false, points: false }, 'closed: collapsed');
  assert.deepEqual(out.opened, { expanded: 'true', controls: out.opened.controls, panel: true, points: true }, 'open: expanded, and it names the panel it controls');
  assert.deepEqual(out.escaped, { expanded: 'false', controls: null, panel: false, points: false }, 'after Escape: collapsed');
  assert.ok(out.focus, 'Escape puts the focus back on the control');
});

test('the state follows every way the panel opens and closes: the control again, a click outside, a link elsewhere, a new bar', { skip }, async (t) => {
  const out = await inBrowser(t, 1440, 900, `async ({ settle }) => {
    let btn = document.querySelector('.act-btn');
    const expanded = () => btn.getAttribute('aria-expanded');
    const open = () => Boolean(document.querySelector('.act-pop:not(.out)'));
    const seen = {};
    btn.click(); await settle();
    seen.clicked = [expanded(), open()];
    btn.click(); await settle();
    seen.clickedAgain = [expanded(), open()];
    btn.click(); await settle();
    document.querySelector('.shell').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await settle();
    seen.outside = [expanded(), open()];
    // A "Show in Agent activity" link elsewhere on the page opens the panel through openActivity.
    const link = document.querySelector('.shell').appendChild(Object.assign(document.createElement('a'), { href: '#', textContent: 'Show in Agent activity' }));
    window.__activity.openActivity(link); await settle();
    seen.link = [expanded(), open()];
    btn.click(); await settle();
    seen.linkThenControl = [expanded(), open()];
    btn.click(); await settle();
    // A new page's bar comes in while the panel is open: its control says open too.
    const tools = document.querySelector('po-tools');
    tools.replaceChildren(window.__activity.activityButton([]));
    btn = tools.querySelector('.act-btn');
    await settle();
    seen.newBar = [expanded(), open()];
    btn.click(); await settle();
    seen.newBarClicked = [expanded(), open()];
    return seen;
  }`);
  assert.deepEqual(out.clicked, ['true', true]);
  assert.deepEqual(out.clickedAgain, ['false', false], 'the control again closes it');
  assert.deepEqual(out.outside, ['false', false], 'a click outside closes it');
  assert.deepEqual(out.link, ['true', true], 'opened from a link elsewhere, the control reports expanded');
  assert.deepEqual(out.linkThenControl, ['false', false], 'and the control then closes it');
  assert.deepEqual(out.newBar, ['true', true], 'a new bar\'s control knows the panel is open');
  assert.deepEqual(out.newBarClicked, ['false', false]);
});

test('on a phone the sheet is the panel: the control reports expanded while the sheet is up, collapsed after Escape', { skip }, async (t) => {
  const out = await inBrowser(t, 360, 800, `async ({ settle }) => {
    const btn = document.querySelector('.act-btn');
    btn.focus();
    btn.click(); await settle();
    const sheet = document.querySelector('.act-pop:not(.out)');
    // The sheet's own box, not its opening animation's: along the bottom, the full width.
    const opened = { expanded: btn.getAttribute('aria-expanded'), sheet: Boolean(sheet) && getComputedStyle(sheet).bottom === '0px' && sheet.offsetWidth === innerWidth, points: document.getElementById(btn.getAttribute('aria-controls')) === sheet };
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    return { opened, escaped: btn.getAttribute('aria-expanded'), gone: !document.querySelector('.act-pop:not(.out)') };
  }`);
  assert.deepEqual(out.opened, { expanded: 'true', sheet: true, points: true }, 'the sheet is up along the bottom, and the control says so');
  assert.equal(out.escaped, 'false');
  assert.ok(out.gone);
});

test('a press on the control closes the panel whichever control or link opened it: the press outside does not leave the click to open it again', { skip }, async (t) => {
  const out = await inBrowser(t, 1440, 900, `async ({ settle }) => {
    let btn = document.querySelector('.act-btn');
    const open = () => Boolean(document.querySelector('.act-pop:not(.out)'));
    // A mouse or a finger: the press comes first, then the click (a keyboard's click has no press and detail 0).
    const press = async () => {
      btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      await settle();
    };
    const seen = {};
    await press();
    seen.opened = [btn.getAttribute('aria-expanded'), open()];
    await press();
    seen.closedByControl = [btn.getAttribute('aria-expanded'), open()];
    const link = document.querySelector('.shell').appendChild(Object.assign(document.createElement('a'), { href: '#', textContent: 'Show in Agent activity' }));
    window.__activity.openActivity(link); await settle();
    await press();
    seen.linkThenPress = [btn.getAttribute('aria-expanded'), open()];
    await press();
    seen.pressAgain = [btn.getAttribute('aria-expanded'), open()];
    // A new page's bar comes in while the panel is open: a press on its control closes it.
    const tools = document.querySelector('po-tools');
    tools.replaceChildren(window.__activity.activityButton([]));
    btn = tools.querySelector('.act-btn');
    await settle();
    await press();
    seen.newBarPress = [btn.getAttribute('aria-expanded'), open()];
    btn.focus();
    btn.click(); await settle(); // then the keyboard opens it again
    seen.keyboardAfter = [btn.getAttribute('aria-expanded'), open()];
    return seen;
  }`);
  assert.deepEqual(out.opened, ['true', true]);
  assert.deepEqual(out.closedByControl, ['false', false]);
  assert.deepEqual(out.linkThenPress, ['false', false], 'opened from a link, a press on the control closes it');
  assert.deepEqual(out.pressAgain, ['true', true], 'and the next press opens it');
  assert.deepEqual(out.newBarPress, ['false', false], 'a new bar\'s control closes the panel the old one opened');
  assert.deepEqual(out.keyboardAfter, ['true', true], 'a keyboard click after that still opens it');
});

// ---------- PL-370: a run that waits for people says what for and what to do in the app ----------

for (const width of [1440, 800, 360]) {
  test(`at ${width}px a waiting run says its whole waiting line, here and of another feature, never Done or --auto`, { skip }, async (t) => {
    const out = await inBrowser(t, width, 800, `async ({ panel, settle }) => {
      const ended = new Date().toISOString();
      const started = window.__state.activity[0].started;
      const concept = { stage: 'layout', reason: 'concept', why: 'the decisions are from earlier concept settings' };
      const facts = { stage: 'decisions', reason: 'facts', why: 'the facts need a confirmed answer' };
      window.__set({
        job: { id: 'j1', kind: 'run', state: 'done', stage: 'decisions', plan: ['decisions'], stages: {}, entries: [], lines: [], started, ended, request: { stage: 'decisions' }, waiting: facts },
        activity: [
          { id: 'j1', label: 'Drawing the decisions', project: 'pennywise', projectName: 'Pennywise budgeting', feature: 'onboarding', kind: 'run', state: 'done', started, ended, waiting: facts, open: '/p/pennywise/f/onboarding/decide' },
          { id: 'w2', label: 'Laying out the screens', project: 'pennywise', projectName: 'Pennywise budgeting', feature: 'a-feature-with-a-rather-long-name-that-goes-on', kind: 'run', state: 'done', started, ended, waiting: concept, open: '/p/pennywise/f/other/layout' },
        ],
      });
      await settle();
      document.querySelector('.act-btn').click(); await settle();
      const pop = document.querySelector('.act-pop');
      const lines = [...pop.querySelectorAll('.act-row')].map((r) => {
        r.scrollIntoView({ block: 'nearest' });
        const box = pop.getBoundingClientRect();
        const d = r.querySelector('.act-d');
        const b = d.getBoundingClientRect();
        return { text: d.textContent, cut: d.scrollWidth > d.clientWidth + 1 || b.left < box.left - 0.5 || b.right > box.right + 0.5 || b.right > innerWidth + 0.5 };
      });
      return { lines, rows: panel().rows, scroll: document.documentElement.scrollWidth <= innerWidth + 1 };
    }`);
    const [here, other] = out.lines;
    assert.equal(here.text, 'Waiting before Decisions: the facts need a confirmed answer. Confirm them in Decide, then draw the decisions.');
    assert.equal(other.text, 'Waiting before Layout: the decisions are from earlier concept settings. Redraw them from Brief, then lay it out again.');
    for (const line of out.lines) assert.equal(line.cut, false, `${line.text} whole inside the panel`);
    for (const r of out.rows) {
      assert.doesNotMatch(r.text, /--auto|\bDone\b/, r.text);
      assert.ok(r.whole, `${r.buttons.join(', ')} whole`);
    }
    assert.ok(out.scroll, 'no sideways scroll');
  });
}

// ---------- PL-236: an ended run is named by what it ran, the same here and from the server ----------

/** A run as the server keeps it (src/server/jobs.js): its stage, its entries among its events, what it waits for. */
const serverRun = (id, feature, state, stage, ran, more = {}) => ({
  id, kind: 'run', state, stage, project: 'pennywise', projectName: 'Pennywise budgeting', feature, started: new Date(Date.now() - 185_000).toISOString(),
  ...(state === 'running' ? {} : { ended: new Date(Date.now() - 60_000).toISOString() }),
  events: ran.map((s) => ({ type: 'usage', stage: s, entry: { stage: s, ok: true, usage: { total: 12000 } } })), ...more,
});

for (const width of [1440, 360]) {
  test(`at ${width}px a finished run is named by the stages it ran and says it is done, here and of another feature; a running one says its stage`, { skip }, async (t) => {
    const facts = { stage: 'decisions', reason: 'facts', why: 'the facts need a confirmed answer' };
    const rows = {
      here: activityRow(serverRun('j1', 'onboarding', 'done', 'export', ['ground', 'research']), true),
      other: activityRow(serverRun('o2', 'a-feature-with-a-rather-long-name-that-goes-on', 'done', 'export', ['facts']), true),
      waits: activityRow(serverRun('w3', 'other', 'done', 'decisions', [], { result: { ran: [], stopped: null, waiting: facts } }), true),
      running: activityRow(serverRun('r4', 'onboarding', 'running', 'research', ['ground']), true),
    };
    const out = await inBrowser(t, width, 800, `async ({ panel, settle }) => {
      const rows = ${JSON.stringify(rows)};
      const say = () => [...document.querySelectorAll('.act-pop .act-row')].map((r) => ({ title: r.querySelector('.act-t').textContent, doing: r.querySelector('.act-d').textContent }));
      const entries = [{ stage: 'ground', usage: { total: 5000 } }, { stage: 'research', usage: { total: 7000 } }];
      const job = { id: 'j1', kind: 'run', state: 'done', stage: 'export', plan: ['ground', 'research', 'export'], stages: {}, entries, lines: [], tokens: 12000,
        started: rows.here.started, ended: rows.here.ended, request: { from: 'ground', to: 'research' } };
      // the stream has not told the open feature's run yet: its row is made from the store
      window.__set({ job, activity: [rows.other, rows.waits] });
      await settle();
      document.querySelector('.act-btn').click(); await settle();
      const fromStore = say();
      // then the stream's row for it
      window.__set({ activity: [rows.here, rows.other, rows.waits] }); await settle();
      const fromStream = say();
      // a waiting run of this feature that ran no stage
      const waitsHere = { ...job, id: 'w3', stage: 'decisions', plan: ['decisions'], entries: [], tokens: null, waiting: ${JSON.stringify(facts)}, request: { stage: 'decisions' } };
      window.__set({ job: waitsHere, activity: [rows.waits] }); await settle();
      const waiting = say();
      const runningHere = { ...job, id: 'r4', state: 'running', stage: 'research', ended: null, line: 'Reading reviews', provider: 'claude', model: 'opus' };
      window.__set({ job: runningHere, activity: [rows.running, rows.other] }); await settle();
      const running = say();
      return { fromStore, fromStream, waiting, running, rows: panel().rows, scroll: document.documentElement.scrollWidth <= innerWidth + 1 };
    }`);
    assert.equal(rows.here.label, 'Ground to Research');
    for (const list of [out.fromStore, out.fromStream]) {
      const [here, other, waits] = list;
      assert.equal(here.title, 'Ground to Research');
      assert.match(here.doing, /^Done · 12k tokens/);
      assert.deepEqual([other.title, other.doing], ['Facts', 'Done']);
      assert.equal(waits.title, 'Decisions');
      assert.match(waits.doing, /^Waiting before Decisions: /);
    }
    assert.deepEqual(out.waiting.map((r) => r.title), ['Decisions'], 'the same name for a waiting run here as from the server');
    assert.match(out.waiting[0].doing, /^Waiting before Decisions: /);
    assert.equal(out.running[0].title, 'Researching');
    for (const r of [...out.fromStore, ...out.fromStream, ...out.waiting, ...out.running]) assert.doesNotMatch(r.title, /Writing the outputs|Drafting|\bdone\b/);
    for (const r of out.rows) assert.ok(r.whole, `${r.buttons.join(', ')} whole`);
    assert.ok(out.scroll, 'no sideways scroll');
  });
}
