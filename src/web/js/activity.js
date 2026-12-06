// Agent activity (PL-216, PL-229): the top bar's one place that shows every agent job in this Playout, across projects
// and features. The control next to Ask is the status line: while agents work it shows the spinner, a short title of
// the job that matters here (the open feature's own job first) and its time, and a count when more than one works;
// idle, a quiet icon; a dot marks a job that ended since the panel was last opened, unless it was watched on its own
// page. As the bar narrows the title and time give way until the spinner and the count are left (activity.css).
// Selecting it opens the panel (a popover; a sheet on a phone): running jobs, then the ones that just ended, each with
// its live line and time, tokens and time when done, the reason when it failed, and Stop, Open, Run again and Dismiss
// as they apply. The open feature's own job (the store's `job`) is told as the job strip used to tell it.
// The rows come from the event stream every page keeps (state.js `activity`), else from GET /api/activity.

import { announcement, elapsed, headline, insidePlayout, rowWords, unseen } from './activity-model.js';
import { api } from './api.js';
import { followed, startJob, watch } from './backlog/follow.js';
import { featureKey } from './backlog/model.js';
import { canRunAgain, runAgainRequest, runName, sameBuild, stripNames, stripWords, waitingLine } from './backlog/progress.js';
import { actions, getState, select } from './state.js';
import { compact, h, icon, popover, spinner, toast } from './ui.js';

const SEEN = 'playout-activity-seen';
const WATCHED = 'playout-activity-watched';     // jobs whose ending was watched on their own page: no dot for them
const DISMISSED = 'playout-activity-dismissed'; // ended jobs put away from the panel in this browser
const KEEP = 40;
const DONE_MS = 7000; // a run done on the feature you are on says so this long, then the control goes quiet
const painters = new Set(); // the controls on the page: told when the panel was looked at, opened or closed
const PANEL_ID = 'act-panel';
let panel = null; // the open panel ({ el, close }), whichever control or link opened it

/** When the panel was last opened in this browser. The first time, now: what ended before is not news. */
let seenHere = null; // when the browser keeps nothing
function seen() {
  try {
    const at = localStorage.getItem(SEEN);
    if (at) return at;
    const now = new Date().toISOString();
    localStorage.setItem(SEEN, now);
    return now;
  } catch {
    return (seenHere ??= new Date().toISOString());
  }
}

/** A short list of ids kept in this browser (or for the page, when it keeps nothing). */
function idList(key) {
  const held = [];
  const read = () => {
    try { const list = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(list) ? list : held; } catch { return held; }
  };
  return {
    read,
    add(id) {
      const list = [...read().filter((x) => x !== id), id].slice(-KEEP);
      held.splice(0, held.length, ...list);
      try { localStorage.setItem(key, JSON.stringify(list)); } catch {}
      painters.forEach((paint) => paint());
    },
  };
}
const watchedEnds = idList(WATCHED);
const dismissed = idList(DISMISSED);

/** The panel is open: whatever ended is seen. The latest end counts too, should the server's clock be ahead. */
function markSeen() {
  const fresh = unseen(getState().activity, seen(), watchedEnds.read());
  if (!fresh.length) return;
  const at = [new Date().toISOString(), ...fresh.map((r) => r.ended)].sort().at(-1);
  seenHere = at;
  try { localStorage.setItem(SEEN, at); } catch {}
  painters.forEach((paint) => paint());
}

/** One polite live region for the page: a job that ends is said once, whichever top bar is on the page. */
let spoken; // the rows last heard
let voice = null;
function sayEndings(rows) {
  const words = announcement(spoken, rows);
  spoken = rows;
  if (!words) return;
  voice ??= document.body.appendChild(h('div.sr', { attrs: { role: 'status', 'aria-live': 'polite' } }));
  voice.textContent = words;
}

const inside = (me) => Boolean(me && (me.owner !== false || me.name));
const owns = () => getState().me?.owner !== false;

/** The open feature's own job, as the job strip told it: { title, what, agent, line } (backlog/progress.js). */
function jobWords(job) {
  const record = getState().feature?.record;
  const keyOf = (id) => {
    const n = record?.stage?.plan?.orders?.findIndex((o) => o.id === id) ?? -1;
    return n < 0 ? id : `${featureKey(record.title)}-${n + 1}`;
  };
  return stripWords(job, followed(job.id), keyOf);
}

/** The name of the open feature's job: the strip's, where it has words of its own for the kind, else its row's label. */
const titleOf = (job, row) => (stripNames(job) || !row?.label ? jobWords(job).title : row.label);

/**
 * The name of the open feature's job in its row of the panel. A run is named as the server names it, so its row reads
 * the same from the store and from the stream (PL-236): the stage it is on while it runs ("Researching", the stream's
 * label), and once it has ended what it ran ("Ground to Research"), with how it ended on the line below.
 */
const rowNameOf = (job, row) => (job.kind !== 'run' ? titleOf(job, row) : job.state === 'running' ? row?.label || titleOf(job, row) : runName(job));

/** Starts the open feature's failed or stopped job again, where the same run can start again. */
async function runAgain(job) {
  const { project, feature } = getState();
  if (job.kind === 'run') await actions.run(runAgainRequest(job));
  else if (job.kind === 'review') await startJob(() => api.review(project.id, feature.id));
  else await startJob(() => api.build(project.id, feature.id, sameBuild(job.request, followed(job.id)?.events, feature.record) ?? undefined));
}

/**
 * Every row the panel lists: the stream's, the open feature's own job among them (put in from the store when the
 * stream has not told it, so it shows whatever the list holds), without the ones put away. The open feature's job
 * comes first in its part of the list.
 */
function panelRows() {
  const { activity, job, project, feature } = getState();
  const away = dismissed.read();
  let rows = (activity ?? []).filter((r) => !away.includes(r.id) || (job && r.id === job.id));
  if (job && !rows.some((r) => r.id === job.id)) {
    rows = [{
      id: job.id, label: jobWords(job).title, project: project?.id ?? null, projectName: project?.name, feature: feature?.id ?? null,
      kind: job.kind, state: job.state, started: job.started, ...(job.ended ? { ended: job.ended } : {}),
      open: insidePlayout(location.pathname) ? location.pathname : '/',
    }, ...rows];
  }
  if (!job) return rows;
  const mine = rows.find((r) => r.id === job.id);
  return [mine, ...rows.filter((r) => r !== mine)];
}

/** The open feature's job, while it is the one in the store. */
const hereJob = (row) => {
  const { job } = getState();
  return job && row && job.id === row.id ? job : null;
};

/** The activity control: the top bar's status line. Keeps itself up to date while it is on the page. */
export function activityButton(cleanups) {
  const sign = h('span.act-i');
  const title = h('span.act-bt', { hidden: true });
  const time = h('span.act-bc', { hidden: true });
  const count = h('b.act-n', { hidden: true });
  const dot = h('i.act-dot', { hidden: true });
  // A press on this control while the panel is open, opened by another control or a link: the popover's press-outside
  // closes it before the click, and the click must not open it again. (A keyboard's click has no press, detail 0.)
  let pressedOpen = false;
  const btn = h('button.btn.sm.quiet.act-btn', {
    type: 'button', attrs: { 'aria-haspopup': 'dialog', 'aria-expanded': 'false' },
    onclick: (e) => {
      const pressed = pressedOpen;
      pressedOpen = false;
      if (panel) panel.close();
      else if (!(pressed && e.detail)) openActivity(btn);
    },
  }, sign, title, time, count, dot);
  const press = (e) => { pressedOpen = Boolean(panel) && btn.contains(e.target); }; // the window hears it before the popover does
  addEventListener('pointerdown', press, true);
  cleanups.push(() => removeEventListener('pointerdown', press, true));
  let spinning = null;
  let asked = false;
  let timer = null;
  let ran = null;     // the open feature's job last seen running: its ending is watched here
  let hiding = null;  // the done job the control is about to let go of
  let hideTimer = null;
  let shown = null;   // the row the control names
  let said = {};      // what the control says: the job's name, how many run, how many ended unseen

  const clockOf = (row) => {
    if (!row) return '';
    if (row.state === 'running') return elapsed(Date.now() - Date.parse(row.started));
    return row.state === 'done' && row.ended ? elapsed(Date.parse(row.ended) - Date.parse(row.started)) : '';
  };
  const tick = () => {
    if (!btn.isConnected && timer) { clearInterval(timer); timer = null; return; }
    time.textContent = clockOf(shown);
    time.hidden = !time.textContent;
    // The name leaves the clock out: a name that changes every second is read again every second while focused.
    const words = [
      said.name,
      said.running ? `${said.running} working` : 'No agents are working',
      said.fresh ? `${said.fresh} ended since you looked` : '',
    ].filter(Boolean).join('; ');
    btn.setAttribute('aria-label', `Agent activity: ${words}`);
    btn.title = `Agent activity: ${words}`;
  };
  const paint = () => {
    const { me, activity, job, project, feature } = getState();
    // Whether the panel (a sheet on a phone) is open, for a screen reader, however it was opened (PL-238).
    btn.setAttribute('aria-expanded', String(Boolean(panel)));
    if (panel) btn.setAttribute('aria-controls', PANEL_ID);
    else btn.removeAttribute('aria-controls');
    btn.hidden = !inside(me);
    if (btn.hidden) return;
    if (activity === undefined && !asked) { asked = true; actions.loadActivity(); }
    if (activity && spoken !== activity) sayEndings(activity);
    // An ending watched on the job's own page is not news: no dot for it.
    if (job?.state === 'running') ran = job.id;
    else if (job && ran === job.id) { ran = null; watchedEnds.add(job.id); }
    // A run done here says so a while, then the control goes quiet, as the strip did.
    if (job?.state !== 'done' || job.id !== hiding) { clearTimeout(hideTimer); hiding = null; }
    if (job?.state === 'done' && hiding !== job.id) { hiding = job.id; hideTimer = setTimeout(() => actions.clearJob(), DONE_MS); }

    const rows = panelRows();
    const { row, count: running } = headline(rows, { project: project?.id, feature: feature?.id, job: job?.id });
    shown = row;
    const here = hereJob(row);
    const fresh = unseen(activity ?? [], seen(), watchedEnds.read()).length;
    if (spinning !== Boolean(running)) { // the spinner is put in once, so it keeps turning while the count changes
      spinning = Boolean(running);
      sign.replaceChildren(spinning ? spinner() : icon('activity'));
    }
    const name = row ? (here ? titleOf(here, row) : row.label) : '';
    title.textContent = name;
    title.hidden = !name;
    said = { name, running, fresh };
    tick();
    count.hidden = !running;
    count.textContent = String(running);
    // One job that runs is told by its title; the count shows when more run, or when the title has given way.
    count.classList.toggle('solo', running === 1 && row?.state === 'running');
    dot.hidden = !fresh;
    btn.dataset.s = running ? 'running' : row ? row.state : 'idle';
    btn.classList.toggle('named', Boolean(name));
    if (row?.state === 'running' && !timer) timer = setInterval(tick, 1000);
    if (row?.state !== 'running' && timer) { clearInterval(timer); timer = null; }
  };
  painters.add(paint);
  cleanups.push(() => painters.delete(paint));
  cleanups.push(select((s) => [s.me, s.activity, s.job, s.project?.id, s.feature?.id, s.feature?.record], paint));
  cleanups.push(watch(paint)); // what is known of a build or review beyond the store, as the strip followed it
  cleanups.push(() => { clearInterval(timer); clearTimeout(hideTimer); });
  const other = (e) => { if (e.key === SEEN || e.key === WATCHED || e.key === DISMISSED) paint(); }; // looked at in another tab
  addEventListener('storage', other);
  cleanups.push(() => removeEventListener('storage', other));
  return btn;
}

let rowIds = 0;
/** One row of the panel. `update(row)` changes it in place, so a focused button keeps its focus. */
function rowView(close) {
  const id = `act-r${++rowIds}`;
  let row = null;
  let job = null; // the open feature's job, when the row is it
  const title = h('div.act-t', { id: `${id}-t` });
  const where = h('span.act-w');
  const doing = h('span.act-d');
  const time = h('span.act-c');
  const line = h('div.act-line', { hidden: true }, h('i'));
  const stop = h('button.btn.sm', {
    type: 'button',
    onclick: async () => {
      if (job) { actions.stopJob(); return; } // the run on screen stops as the strip stopped it
      stop.disabled = true;
      try { await actions.stopActivity(row.id); } catch (error) { stop.disabled = false; toast(error.message, { quiet: true }); }
    },
  }, icon('stop'), 'Stop');
  const again = h('button.btn.sm', {
    type: 'button',
    onclick: () => { again.disabled = true; runAgain(job).finally(() => { again.disabled = false; }); },
  }, 'Run again');
  const dismiss = h('button.btn.sm', {
    type: 'button',
    onclick: () => {
      dismissed.add(row.id);
      if (job) actions.clearJob();
    },
  }, 'Dismiss');
  const open = h('a.btn.sm', { onclick: () => close() }, 'Open', icon('arrow'));
  // Focusable from code only, so Show in Agent activity (PL-237) can put the focus on its job, which is then read by
  // its name and what it does.
  const el = h('article.act-row', { attrs: { tabindex: '-1', 'aria-labelledby': `${id}-t`, 'aria-describedby': `${id}-m` } },
    title, h('div.act-m', { id: `${id}-m` }, where, doing, time), line, h('div.act-b', stop, again, dismiss, open));
  let label = null;
  let running = null;
  const tick = () => {
    if (!row) return;
    const words = rowWords(row);
    where.textContent = words.where;
    where.hidden = !words.where;
    if (!job || !stripNames(job)) {
      // a kind the strip had no words of its own for says the server's step, and, once done here, its tokens
      // a run that waits for people says what for and what to do here, not that it is done (PL-370)
      const ended = row.state === 'done' && row.waiting ? waitingLine(row.waiting) : words.doing;
      doing.textContent = [ended, job?.state === 'done' && job.tokens ? `${compact(job.tokens)} tokens` : ''].filter(Boolean).join(' · ');
      time.textContent = words.time;
      return;
    }
    // The open feature's job says what the strip said: the part at hand, the model, the live line, its time; when it
    // is done its tokens and time; when it failed, why.
    const said = jobWords(job);
    const model = said.agent ? [job.provider, job.model].filter(Boolean).join(' · ') : '';
    // a line that is only "Starting" (autopilot before its first worker, PL-208) gives way to the server's step or agent
    const line = said.line === 'Starting' && job.state === 'running' ? words.doing : said.line;
    const tokens = job.tokens ? `${compact(job.tokens)} tokens` : '';
    let text = line ?? (tokens || 'Finished');
    // An ended run is named by what it ran (rowNameOf), so its line says how it ended, as another feature's row does.
    if (job.kind === 'run' && job.state === 'done' && !job.waiting) text = ['Done', tokens].filter(Boolean).join(' · ');
    if (job.kind === 'run' && job.state === 'failed') text = `Failed: ${line}`;
    doing.textContent = [said.what, model, text].filter(Boolean).join(' · ');
    time.textContent = elapsed((job.ended ? Date.parse(job.ended) : Date.now()) - Date.parse(job.started));
  };
  const update = (next) => {
    row = next;
    job = hereJob(row);
    el.dataset.s = row.state;
    el.dataset.job = row.id;
    el.classList.toggle('here', Boolean(job));
    const name = job ? rowNameOf(job, row) : row.label;
    if (label !== name || running !== (row.state === 'running')) {
      label = name;
      running = row.state === 'running';
      title.replaceChildren(...(running ? [spinner()] : []), h('span', name));
    }
    tick();
    line.hidden = !row.progress;
    if (row.progress) line.firstChild.style.width = `${Math.round((100 * row.progress.done) / row.progress.total)}%`;
    stop.hidden = job ? !(running && owns()) : !(row.stoppable && getState().me?.owner !== false);
    again.hidden = !(job && ['failed', 'stopped'].includes(job.state) && owns() && canRunAgain(job));
    dismiss.hidden = running;
    open.href = insidePlayout(row.open) ? row.open : '/';
    open.setAttribute('aria-label', `Open: ${name}`);
    stop.setAttribute('aria-label', `Stop: ${name}`);
  };
  return { el, update, tick };
}

/** The controls say whether the panel is open. */
function setPanel(next) {
  panel = next;
  painters.forEach((paint) => paint());
}

/**
 * Opens the panel under the control. It follows the jobs while it is open, and stays open as the page resizes.
 * Opened from anywhere (a link elsewhere too), every activity control on the page reports it expanded until it closes.
 */
export function openActivity(anchor) {
  let pop = null;
  pop = popover(anchor, (close) => {
    const views = new Map(); // job id → rowView
    const working = h('div.act-h', 'Working');
    const ended = h('div.act-h', 'Recently');
    const empty = h('p.act-empty', 'No agents are working.');
    const list = h('div.act-list');
    // The panel itself takes the focus as it opens, so Tab goes on to its rows whatever they hold.
    const box = h('div.act', { attrs: { tabindex: '-1', 'aria-label': 'Agent activity' } },
      h('div.pop-h', h('b', 'Agent activity'), 'What agents are doing in this Playout, and what they just finished.'), list);
    const paint = () => {
      const rows = panelRows();
      for (const id of views.keys()) if (!rows.some((r) => r.id === id)) views.delete(id);
      const viewOf = (r) => {
        if (!views.has(r.id)) views.set(r.id, rowView(close));
        const view = views.get(r.id);
        view.update(r);
        return view.el;
      };
      const run = rows.filter((r) => r.state === 'running');
      const done = rows.filter((r) => r.state !== 'running');
      const want = [
        ...(run.length ? [working, ...run.map(viewOf)] : [empty]),
        ...(done.length ? [ended, ...done.map(viewOf)] : []),
      ];
      // Put back only when the order changed: moving a focused button would lose its focus.
      if (want.length !== list.children.length || want.some((el, i) => list.children[i] !== el)) list.replaceChildren(...want);
      markSeen();
    };
    const tick = () => {
      if (!box.isConnected) return stopFollowing();
      views.forEach((view) => view.tick());
    };
    const unsubscribe = select((s) => [s.activity, s.job, s.me, s.feature?.record], paint);
    const unwatched = watch(paint);
    const repaint = () => paint();
    painters.add(repaint); // a row put away
    const timer = setInterval(tick, 1000);
    const stopFollowing = () => { unsubscribe(); unwatched(); painters.delete(repaint); clearInterval(timer); };
    return box;
  }, { cls: 'act-pop', minWidth: 'min(340px, calc(100vw - 16px))', follow: true, onClose: () => {
    pop?.el.removeAttribute('id'); // a panel fading out leaves the id to the next one
    if (panel && panel === pop) setPanel(null);
  } });
  if (pop) {
    pop.el.id = PANEL_ID;
    pop.el.setAttribute('aria-label', 'Agent activity');
    setPanel(pop);
  }
  return pop;
}

/**
 * Agent activity with one job's row in focus (PL-237: the Brief's "Show in Agent activity"). Opens the panel as the
 * top bar's control opens it (a press on it), unless it is open already, then puts the focus on the job's row.
 */
export function showInActivity(id) {
  if (!document.querySelector('.act-pop:not(.out)')) [...document.querySelectorAll('.act-btn')].find((b) => b.getClientRects().length)?.click();
  const row = document.querySelector(`.act-pop:not(.out) .act-row[data-job="${CSS.escape(id)}"]`);
  row?.focus({ preventScroll: true });
  row?.scrollIntoView({ block: 'nearest' });
  return Boolean(row);
}
