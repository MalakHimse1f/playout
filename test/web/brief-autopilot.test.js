// PL-237: the Brief page's autopilot card says autopilot is working and offers "Show in Agent activity"; Agent activity
// is the one place that lists the job and stops it. The card keeps what Agent activity does not show (the steps done,
// what it answered for you), and the button opens the panel (a sheet on a phone) with focus on the job's row.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

const root = new URL('../../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const web = (file) => read(`src/web/${file}`);

test('the Brief passes the card a way into Agent activity, not a Stop of its own', () => {
  const brief = web('js/steps/brief.js');
  const call = /autopilotPanel\(run, \{[\s\S]*?\}\)\)?;/.exec(brief)?.[0] ?? '';
  assert.match(call, /onShow: \(\) => showInActivity\(/, 'Show in Agent activity opens the panel on the job');
  assert.doesNotMatch(call, /onStop|stopJob/, 'the card has no Stop');
  assert.match(brief, /import \{ showInActivity \} from '\.\.\/activity\.js';/);
  assert.match(brief, /if \(pilot\.firstElementChild\?\.outerHTML !== next\.outerHTML\) clear\(pilot, next\);/, 'the card is put in again only when it changed, so its button keeps the focus');
});

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const moduleUrl = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;

/** activity.js and autopilot.js with the store, the api and the Backlog's follower stood in; ui.js and the models real. */
function modules() {
  const ui = moduleUrl(web('js/ui.js'));
  const state = moduleUrl(`
    const subs = new Set();
    export const getState = () => window.__state;
    export const select = (pick, fn) => { const s = { pick, fn }; subs.add(s); fn(pick(window.__state)); return () => subs.delete(s); };
    window.__set = (next) => { Object.assign(window.__state, next); subs.forEach((s) => s.fn(s.pick(window.__state))); };
    export const actions = {
      loadActivity() {}, clearJob() {}, stopJob() { window.__calls.push('stopJob'); },
      async stopActivity(id) { window.__calls.push('stopActivity:' + id); }, async run() {},
    };`);
  const map = {
    './activity-model.js': moduleUrl(web('js/activity-model.js')),
    './state.js': state,
    './ui.js': ui,
    './backlog/progress.js': moduleUrl(web('js/backlog/progress.js')),
    './backlog/follow.js': moduleUrl('export const followed = () => null; export const watch = () => () => {}; export const startJob = async () => {};'),
    './api.js': moduleUrl('export const api = {}; export const request = async () => ({});'),
    './backlog/model.js': moduleUrl('export const featureKey = (title) => String(title).slice(0, 2).toUpperCase();'),
  };
  let activity = web('js/activity.js');
  for (const [from, to] of Object.entries(map)) activity = activity.replaceAll(`'${from}'`, `'${to}'`);
  assert.doesNotMatch(activity, /from '\.\.?\//, 'every import of activity.js is stood in or real');
  const autopilot = web('js/autopilot.js').replaceAll("'./ui.js'", `'${ui}'`);
  assert.doesNotMatch(autopilot, /from '\.\.?\//);
  return { activity: moduleUrl(activity), autopilot: moduleUrl(autopilot) };
}

function styles() {
  const hrefs = [...web('index.html').matchAll(/<link rel="stylesheet" href="\/([^"]+)"/g)].map((m) => m[1].replace(/^web\//, 'src/web/'));
  return hrefs.map((href) => read(href)).join('\n');
}

const BAR = `<div class="app" id="app"><div class="view ws"><header class="top">
  <div class="top-l"><a class="brand" href="#"><svg></svg><span>Playout</span></a><nav class="crumb"><i></i><b>Onboarding</b></nav></div>
  <div class="top-c"></div>
  <div class="top-r"><po-tools></po-tools><button class="seat" type="button"><i>LF</i><b>P</b></button></div>
  </header><div class="shell" style="overflow:auto;padding:16px"><div class="pilot" style="max-width:420px"></div></div></div></div>`;

const RUN = {
  state: 'running', started: '2026-12-06T10:00:00Z', tools: [],
  now: [{ worker: 'reviews', label: 'Reading App Store reviews for YNAB', since: '2026-12-06T10:01:00Z' }, { worker: 'forums', label: 'Reading forum posts', since: '2026-12-06T10:01:00Z' }],
  steps: [{ id: 'competitors', label: 'Found 5 competitors', state: 'done', worker: 'orchestrator' }, { id: 'reviews', label: 'Reading reviews', state: 'running', worker: 'reviews' }],
  assumptions: [{ question: 'Who is it for?', answer: 'Couples budgeting together', why: 'The brief says shared' }],
  concepts: [],
};

async function inBrowser(t, width, height, script) {
  const dir = tempDir(t);
  const { activity, autopilot } = modules();
  const started = new Date(Date.now() - 120_000).toISOString();
  const state = {
    me: { name: 'Lane', seat: 'product', owner: true },
    project: { id: 'pennywise', name: 'Pennywise budgeting' },
    feature: { id: 'onboarding', record: { title: 'Onboarding', stage: {} } },
    job: { id: 'j1', kind: 'autopilot', state: 'running', started, line: 'Reading forum posts', autopilot: RUN, request: {} },
    activity: [
      { id: 'other', label: 'Building SS-001', project: 'pennywise', feature: null, kind: 'backlog-build', state: 'running', started, stoppable: true, open: '/p/pennywise' },
      { id: 'j1', label: 'Drawing concepts', project: 'pennywise', feature: 'onboarding', kind: 'autopilot', state: 'running', started, stoppable: true, open: '/p/pennywise/f/onboarding/concepts' },
    ],
  };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${styles()}</style>
      ${BAR}
      <output>Waiting</output>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(String(event.reason?.message ?? event.reason)));
        window.__calls = [];
        window.__state = ${JSON.stringify(state)};
      </script>
      <script type="module">
        import { activityButton, showInActivity } from ${JSON.stringify(activity)};
        import { autopilotPanel } from ${JSON.stringify(autopilot)};
        const settle = (ms = 300) => new Promise((resolve) => { setTimeout(resolve, ms); });
        const shown = (el) => Boolean(el) && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
        const whole = (el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.left >= -0.5 && r.right <= innerWidth + 0.5 && r.top >= -0.5 && r.bottom <= innerHeight + 0.5
            && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        };
        try {
          document.querySelector('po-tools').append(activityButton([]));
          document.querySelector('.pilot').append(autopilotPanel(${JSON.stringify(RUN)}, {
            running: true, stopping: false, onShow: () => showInActivity('j1'), fileUrl: (f) => f, conceptsUrl: '#',
          }));
          await settle();
          const out = await (${script})({ settle, shown, whole });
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

for (const width of [1440, 800, 360]) {
  test(`at ${width}px the card says autopilot is working and Show in Agent activity opens the panel on the job, its only Stop`, { skip }, async (t) => {
    const out = await inBrowser(t, width, 800, `async ({ settle, shown, whole }) => {
      const card = document.querySelector('.ap');
      const buttons = [...card.querySelectorAll('button, a')].filter(shown);
      const show = buttons.find((b) => b.textContent.trim() === 'Show in Agent activity');
      const before = {
        head: card.querySelector('.ap-h').textContent,
        buttons: buttons.map((b) => b.textContent.trim()),
        live: Boolean(card.querySelector('.ap-now')),
        steps: [...card.querySelectorAll('.ap-done li')].map((li) => li.textContent),
        answers: card.querySelector('.ap-answers')?.textContent ?? '',
        popup: show?.getAttribute('aria-haspopup'),
        whole: show ? whole(show) : false,
      };
      show.focus();
      show.click(); await settle();
      const pop = document.querySelector('.act-pop');
      const focus = document.activeElement;
      const row = focus?.closest?.('.act-row');
      const opened = {
        open: Boolean(pop),
        // PL-238: the top bar's control says the panel it opened is expanded, opened from the Brief as from itself.
        expanded: document.querySelector('.act-btn').getAttribute('aria-expanded'),
        controls: document.querySelector('.act-btn').getAttribute('aria-controls') === pop?.id,
        focusOnRow: Boolean(row) && focus === row && row.dataset.job === 'j1',
        rowText: row?.textContent ?? '',
        name: document.getElementById(row?.getAttribute('aria-labelledby'))?.textContent ?? '',
        description: document.getElementById(row?.getAttribute('aria-describedby'))?.textContent ?? '',
        stopsForJob: [...document.querySelectorAll('button')].filter((b) => shown(b) && /^Stop$/.test(b.textContent.trim()) && b.closest('.act-row')?.dataset.job === 'j1').length,
        stopsOutside: [...document.querySelectorAll('button')].filter((b) => shown(b) && /Stop/.test(b.textContent) && !b.closest('.act-pop')).length,
        rowWhole: row ? [...row.querySelectorAll('.act-b .btn')].filter(shown).every(whole) : false,
      };
      // Pressed again while the panel is open (from the keyboard: no press outside closes it first), it stays open.
      show.click(); await settle();
      const again = { open: Boolean(document.querySelector('.act-pop:not(.out)')), focusOnRow: document.activeElement?.dataset?.job === 'j1', expanded: document.querySelector('.act-btn').getAttribute('aria-expanded') };
      // Pressed with a pointer while it is open: the press closes it, and the click opens it again on the job.
      show.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); show.click(); await settle();
      const pointer = { open: Boolean(document.querySelector('.act-pop:not(.out)')), focusOnRow: document.activeElement?.dataset?.job === 'j1', expanded: document.querySelector('.act-btn').getAttribute('aria-expanded') };
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle(50);
      const closed = { open: Boolean(document.querySelector('.act-pop:not(.out)')), focus: document.activeElement?.className ?? '', expanded: document.querySelector('.act-btn').getAttribute('aria-expanded') };
      return { before, opened, again, pointer, closed };
    }`);
    assert.equal(out.before.head, 'Autopilot is working');
    assert.deepEqual(out.before.buttons, ['Show in Agent activity'], 'no Stop on the card');
    assert.equal(out.before.live, false, 'no second live list of the job');
    assert.deepEqual(out.before.steps, ['Found 5 competitors'], 'the steps done stay');
    assert.match(out.before.answers, /Couples budgeting together/, 'and what it answered for you');
    assert.equal(out.before.popup, 'dialog', 'the button says it opens a dialog');
    assert.ok(out.before.whole, 'the button is whole on screen');
    assert.ok(out.opened.open, 'Agent activity opened');
    assert.equal(out.opened.expanded, 'true', 'and its control reports it expanded');
    assert.ok(out.opened.controls, 'naming the panel it controls');
    assert.ok(out.opened.focusOnRow, 'focus is on the autopilot job in Agent activity');
    assert.equal(out.opened.name, 'Autopilot', 'a screen reader hears the job by name');
    assert.match(out.opened.description, /Reading forum posts/, 'and what it does now');
    assert.equal(out.opened.stopsForJob, 1, 'its one Stop is in Agent activity');
    assert.equal(out.opened.stopsOutside, 0, 'and none outside it');
    assert.ok(out.opened.rowWhole, 'the row\'s buttons are whole');
    assert.deepEqual(out.again, { open: true, focusOnRow: true, expanded: 'true' }, 'pressed again it stays open, not toggled shut');
    assert.deepEqual(out.pointer, { open: true, focusOnRow: true, expanded: 'true' });
    assert.equal(out.closed.open, false, 'Escape closes it');
    assert.match(out.closed.focus, /act-btn/, 'and focus goes to the Agent activity control');
    assert.equal(out.closed.expanded, 'false', 'which reports it collapsed');
  });
}

// PL-396: a run Playout found left running when it started is stopped on disk, with a plain note the card shows.
const LEFT = {
  ...RUN, state: 'stopped', finished: '2026-12-06T11:00:00Z', now: [],
  steps: [RUN.steps[0], { ...RUN.steps[1], state: 'stopped' }],
  note: 'Playout stopped while this run was going. No concepts were kept.',
};

test('PL-396: after a restart, a run Playout found left running says stopped with its note, nothing live', { skip }, async (t) => {
  const out = await inBrowser(t, 360, 800, `async ({ settle, shown }) => {
    window.__set({ job: null, activity: [] });
    const card = autopilotPanel(${JSON.stringify(LEFT)}, { running: false, onShow() {}, fileUrl: (f) => f, conceptsUrl: '#' });
    document.querySelector('.pilot').replaceChildren(card);
    await settle(50);
    return {
      head: card.querySelector('.ap-h').textContent,
      spinning: Boolean(card.querySelector('.wk-spin')),
      notes: [...card.querySelectorAll('.ap-note')].filter(shown).map((n) => n.textContent),
      steps: [...card.querySelectorAll('.ap-done li')].map((li) => li.textContent),
      buttons: [...card.querySelectorAll('button')].filter(shown).map((b) => b.textContent.trim()),
      clipped: card.scrollWidth > card.clientWidth + 1,
    };
  }`);
  assert.equal(out.head, 'Autopilot stopped');
  assert.equal(out.spinning, false);
  assert.deepEqual(out.notes, [LEFT.note]);
  assert.deepEqual(out.steps, ['Found 5 competitors', '–Reading reviews'], 'the step it was on is listed, stopped');
  assert.deepEqual(out.buttons, [], 'no Show in Agent activity: no job runs it');
  assert.equal(out.clipped, false);
});
