// Agent activity (PL-216): the top bar's one place that shows every agent job in this Playout, across projects and
// features. The button next to Ask turns into a spinner with a count while agents work, and shows a dot when a job
// ended since the panel was last opened. The panel (a popover; a sheet on a phone) lists running jobs, then the ones
// that just ended, each with Open (the page where its result shows up) and, for the owner, Stop.
// The rows come from the event stream every page keeps (state.js `activity`), else from GET /api/activity.

import { announcement, insidePlayout, rowWords, unseen } from './activity-model.js';
import { actions, getState, select } from './state.js';
import { h, icon, popover, spinner, toast } from './ui.js';

const SEEN = 'playout-activity-seen';
const painters = new Set(); // the buttons on the page: told when the panel was looked at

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

/** The panel is open: whatever ended is seen. The latest end counts too, should the server's clock be ahead. */
function markSeen() {
  const fresh = unseen(getState().activity, seen());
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

/** The activity button. Keeps itself up to date while it is on the page. */
export function activityButton(cleanups) {
  const sign = h('span.act-i');
  const count = h('b.act-n', { hidden: true });
  const dot = h('i.act-dot', { hidden: true });
  const btn = h('button.btn.sm.quiet.act-btn', { type: 'button', attrs: { 'aria-haspopup': 'dialog' }, onclick: () => openActivity(btn) }, sign, count, dot);
  let spinning = null;
  let asked = false;
  const paint = () => {
    const { me, activity } = getState();
    btn.hidden = !inside(me);
    if (btn.hidden) return;
    if (activity === undefined && !asked) { asked = true; actions.loadActivity(); }
    const rows = activity ?? [];
    if (activity && spoken !== activity) sayEndings(activity);
    const running = rows.filter((r) => r.state === 'running').length;
    const fresh = unseen(rows, seen()).length;
    if (spinning !== Boolean(running)) { // the spinner is put in once, so it keeps turning while the count changes
      spinning = Boolean(running);
      sign.replaceChildren(spinning ? spinner() : icon('activity'));
    }
    count.hidden = !running;
    count.textContent = String(running);
    dot.hidden = !fresh;
    btn.dataset.s = running ? 'running' : 'idle';
    const words = [running ? `${running} working` : 'No agents are working', fresh ? `${fresh} ended since you looked` : ''].filter(Boolean).join(', ');
    btn.setAttribute('aria-label', `Agent activity: ${words}`);
    btn.title = `Agent activity: ${words}`;
  };
  painters.add(paint);
  cleanups.push(() => painters.delete(paint));
  cleanups.push(select((s) => [s.me, s.activity], paint));
  const other = (e) => { if (e.key === SEEN) paint(); }; // looked at in another tab
  addEventListener('storage', other);
  cleanups.push(() => removeEventListener('storage', other));
  return btn;
}

/** One row of the panel. `update(row)` changes it in place, so a focused button keeps its focus. */
function rowView(close) {
  let row = null;
  const title = h('div.act-t');
  const where = h('span.act-w');
  const doing = h('span.act-d');
  const time = h('span.act-c');
  const line = h('div.act-line', { hidden: true }, h('i'));
  const stop = h('button.btn.sm', {
    type: 'button',
    onclick: async () => {
      stop.disabled = true;
      try { await actions.stopActivity(row.id); } catch (error) { stop.disabled = false; toast(error.message, { quiet: true }); }
    },
  }, icon('stop'), 'Stop');
  const open = h('a.btn.sm', { onclick: () => close() }, 'Open', icon('arrow'));
  const el = h('article.act-row', title, h('div.act-m', where, doing, time), line, h('div.act-b', stop, open));
  let label = null;
  let running = null;
  const tick = () => {
    if (!row) return;
    const words = rowWords(row);
    where.textContent = words.where;
    where.hidden = !words.where;
    doing.textContent = words.doing;
    time.textContent = words.time;
  };
  const update = (next) => {
    row = next;
    el.dataset.s = row.state;
    if (label !== row.label || running !== (row.state === 'running')) {
      label = row.label;
      running = row.state === 'running';
      title.replaceChildren(...(running ? [spinner()] : []), h('span', row.label));
    }
    tick();
    line.hidden = !row.progress;
    if (row.progress) line.firstChild.style.width = `${Math.round((100 * row.progress.done) / row.progress.total)}%`;
    stop.hidden = !(row.stoppable && getState().me?.owner !== false);
    open.href = insidePlayout(row.open) ? row.open : '/';
    open.setAttribute('aria-label', `Open: ${row.label}`);
  };
  return { el, update, tick };
}

/** Opens the panel under the button. It follows the jobs while it is open. */
export function openActivity(anchor) {
  const pop = popover(anchor, (close) => {
    const views = new Map(); // job id → rowView
    const working = h('div.act-h', 'Working');
    const ended = h('div.act-h', 'Recently');
    const empty = h('p.act-empty', 'No agents are working.');
    const list = h('div.act-list');
    // The panel itself takes the focus as it opens, so Tab goes on to its rows whatever they hold.
    const box = h('div.act', { attrs: { tabindex: '-1', 'aria-label': 'Agent activity' } },
      h('div.pop-h', h('b', 'Agent activity'), 'What agents are doing in this Playout, and what they just finished.'), list);
    const paint = () => {
      const rows = getState().activity ?? [];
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
    const unsubscribe = select((s) => s.activity, paint);
    const timer = setInterval(tick, 1000);
    const stopFollowing = () => { unsubscribe(); clearInterval(timer); };
    return box;
  }, { cls: 'act-pop', minWidth: 340 });
  pop?.el.setAttribute('aria-label', 'Agent activity');
  return pop;
}
