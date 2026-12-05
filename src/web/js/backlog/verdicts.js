// A verdict for every scenario after a build, as Backlog and Spec show it: met, missed, or could not be checked,
// with the evidence to look at and what a person can do about each one. The verdicts are in the record
// (core/verdicts.js); the pictures are the feature's files.

import { SHOWN_WORDS, verdictState } from '/core/verdicts.js';
import { api } from '../api.js';
import { poseText } from '../steps/common.js';
import { dialog, h, plural, relTime } from '../ui.js';

/** The name sheets.js gives a screen's picture in one target and state. */
const safe = (s) => String(s).replace(/[^a-z0-9._-]+/gi, '-');
export const pictureName = (screen, target, state) => `${safe(screen)}__${safe(target)}__${safe(state)}.png`;

const MARKS = { met: 'Met', missed: 'Missed', unknown: 'Could not be checked', accepted: 'Accepted', none: 'Not checked yet' };

/** The round mark of a verdict: a tick, a cross, a question mark, or an empty ring. */
export const verdictMark = (shown) => h('i.vd-m', { data: { v: shown }, title: MARKS[shown], attrs: { role: 'img', 'aria-label': MARKS[shown] } });

const STOPPED = {
  rounds: (n) => `Stopped after ${plural(n, 'fix round')}, the most this project allows. A person decides the rest.`,
  allowance: () => 'Stopped: the agent time spent reached the allowance. A person decides the rest.',
  off: () => 'Fix rounds are off in this project, so misses wait for a person.',
  outside: () => 'An agent outside Playout built it, so Playout does not send misses to its own builder. A person decides.',
};

/**
 * What a verdict list needs from the step that shows it:
 * { record, kits, files: { has(path), url(path) }, canAct, why, judge(id, call, why), send(ids), change(id), live }.
 * `canAct`: the person may start agents now; `why` says why not. `live` is the running review or null.
 */
export function verdictContext({ s, actions, files, live = null, why = null, send, change }) {
  return {
    record: s.view.record,
    kits: s.kits,
    files,
    live,
    canAct: !why,
    why,
    judge: (id, call, reason) => actions.applyOp('judgeScenario', id, call, ...(reason ? [reason] : [])),
    send,
    change,
  };
}

function evidenceLink(e, ctx, label) {
  if (e.kind !== 'screen') return h('code.vd-where', e.where);
  const name = pictureName(e.screen, e.target, e.state);
  const side = `compare/${name}`;
  const wire = `out/wires/${name}`;
  const where = `${e.where.split(',')[0]}, ${poseText(e.target, e.state, ctx.kits)}`;
  const href = ctx.files.has(side) ? ctx.files.url(side) : ctx.files.has(wire) ? ctx.files.url(wire) : null;
  return href
    ? h('a.lk', { href, target: '_blank', rel: 'noopener', title: ctx.files.has(side) ? 'The wireframe beside the built app' : 'The wireframe' }, label ?? where)
    : h('span', label ?? where);
}

const KIND_WORDS = { test: 'Test', code: 'Code', screen: 'Screen' };

function evidenceList(item, ctx) {
  if (!item.evidence.length) return null;
  // A screen in several targets and states is one line: its name, then a link per state.
  const screens = new Map();
  for (const e of item.evidence.filter((x) => x.kind === 'screen')) {
    const name = e.where.split(',')[0];
    if (!screens.has(name)) screens.set(name, []);
    screens.get(name).push(e);
  }
  const shotless = item.evidence.some((e) => e.kind === 'screen' && !e.shot);
  return h('ul.vd-ev',
    item.evidence.filter((e) => e.kind !== 'screen').map((e) => h('li', h('span.vd-k', KIND_WORDS[e.kind]), evidenceLink(e, ctx), e.note ? h('small', e.note) : null)),
    [...screens].map(([name, list]) => h('li', h('span.vd-k', KIND_WORDS.screen), h('span.vd-where', `${name}: `,
      list.flatMap((e, i) => [i ? ', ' : null, evidenceLink(e, ctx, poseText(e.target, e.state, ctx.kits))])))),
    shotless ? h('li', h('small', 'This review took no screenshot of some of them.')) : null);
}

/** The pictures of a scenario's screens, large: the side-by-side when there is one, else the wireframe and the screenshot. */
function pictures(item, ctx) {
  const screens = item.evidence.filter((e) => e.kind === 'screen');
  if (!screens.length) return h('p.vd-none', 'No screen shows this scenario, so there is no picture to look at.');
  return h('div.vd-pics', screens.map((e) => {
    const name = pictureName(e.screen, e.target, e.state);
    const side = ctx.files.has(`compare/${name}`) ? `compare/${name}` : null;
    const list = side ? [[side, 'Wireframe and built app']] : [[`out/wires/${name}`, 'Wireframe'], ...(e.shot ? [[`shots/${name}`, 'Built app']] : [])];
    return h('figure.vd-pic',
      h('figcaption', evidenceLink(e, ctx), e.shot ? null : h('small', e.note ?? 'No screenshot')),
      h('div.vd-pic-row', list.filter(([path]) => ctx.files.has(path)).map(([path, alt]) =>
        h('a', { href: ctx.files.url(path), target: '_blank', rel: 'noopener' }, h('img', { src: ctx.files.url(path), alt, loading: 'lazy' })))),
      list.some(([path]) => ctx.files.has(path)) ? null : h('p.vd-none', 'The pictures are not drawn yet. Run the review again to draw them.'));
  }));
}

// ---------- what a person does ----------

async function accept(item, ctx) {
  const field = h('textarea.ta', { rows: 3, maxLength: 600, attrs: { 'aria-label': 'Why it can stay as it is', placeholder: 'Why it can stay as it is' } });
  const ok = await dialog({
    title: 'Accept as it is',
    sub: item.title,
    body: h('div.vd-dlg', h('p', 'The scenario counts as done without the change. Your reason is kept with it, and it holds until the scenario changes.'),
      h('label.field', h('span.lbl', 'Reason'), field)),
    actions: [{ label: 'Cancel' }, {
      label: 'Accept as it is', primary: true,
      on: async () => {
        if (!field.value.trim()) { field.focus(); throw new Error('Say why it can stay as it is.'); }
        return (await ctx.judge(item.id, 'accept', field.value.trim())) ? true : undefined;
      },
    }],
  });
  requestAnimationFrame(() => field.focus());
  return ok;
}

async function look(item, ctx) {
  return dialog({
    title: item.title,
    sub: item.why ?? 'Look at the evidence and say whether the scenario is met.',
    wide: true,
    body: h('div.vd-dlg', h('dl.vd-then', h('dt', 'Then'), h('dd', item.then)), evidenceList(item, ctx), pictures(item, ctx)),
    actions: [
      { label: 'Cancel' },
      { label: 'It is missed', on: async () => ((await ctx.judge(item.id, 'missed')) ? true : undefined) },
      { label: 'It is met', primary: true, on: async () => ((await ctx.judge(item.id, 'met')) ? true : undefined) },
    ],
  });
}

async function send(items, ctx) {
  const many = items.length > 1;
  const ok = await dialog({
    title: 'Send to a builder',
    sub: many ? plural(items.length, 'missed scenario') : items[0].title,
    body: h('div.vd-dlg', h('p', `One build call works on ${many ? 'them' : 'it'} with what the review found. Then Playout runs the checks and the review again. It runs on the build agent and spends from that account.`)),
    actions: [{ label: 'Cancel' }, { label: 'Send to builder', primary: true, on: () => true }],
  });
  if (ok) await ctx.send(items.map((x) => x.id));
}

function actionsFor(item, ctx) {
  const off = !ctx.canAct;
  const title = off ? ctx.why : undefined;
  const btn = (label, run, { primary = false, disabled = false } = {}) =>
    h(`button.btn.sm${primary ? '.pri' : ''}`, { type: 'button', disabled, title, onclick: run }, label);
  if (item.shown === 'missed') {
    return h('div.vd-acts',
      btn('Accept', () => accept(item, ctx)),
      btn('Change the spec', () => ctx.change(item.id)),
      item.orders.length ? btn('Send to builder', () => send([item], ctx), { primary: true, disabled: off }) : null);
  }
  if (item.shown === 'unknown') return h('div.vd-acts', btn('Accept', () => accept(item, ctx)), btn('Look', () => look(item, ctx), { primary: true }));
  if (item.call) return h('div.vd-acts', h('button.lk', { type: 'button', onclick: () => ctx.judge(item.id, 'undo') }, 'Take back'));
  return null;
}

function callLine(item) {
  const c = item.call;
  if (!c) return null;
  if (c.call === 'accept') return h('p.vd-call', `Accepted by ${c.by} ${relTime(c.at)}: ${c.why}`);
  return h('p.vd-call', `${c.by} looked ${relTime(c.at)} and says it is ${c.call}.${c.why ? ` ${c.why}` : ''}`);
}

// A person's call stands over what the review said; the review's words are kept beside it.
const overruled = (item) => Boolean(item.v && item.v !== item.shown);
const REVIEW_SAID = { met: 'it is met', missed: 'it is missed', unknown: 'it could not be checked' };

/** One scenario's verdict: the mark, the scenario, why, the evidence, and what a person can do. */
export function verdictRow(item, ctx, { number = true, title = true, evidence = true } = {}) {
  return h(`div.vd-row${item.needs ? '.needs' : ''}`, { data: { v: item.shown, scenario: item.id } },
    verdictMark(item.shown),
    h('div.vd-t',
      title ? h('b', number ? h('span.vd-n', String(item.n)) : null, item.title) : null,
      h('span.vd-word', SHOWN_WORDS[item.shown], item.why && !overruled(item) ? h('span', `. ${item.why}`) : '.'),
      callLine(item),
      overruled(item) ? h('p.vd-call', `The review said ${REVIEW_SAID[item.v]}${item.why ? `: ${item.why}` : '.'}`) : null,
      evidence ? evidenceList(item, ctx) : null),
    actionsFor(item, ctx));
}

/** "4 met, 1 missed, 1 could not be checked". */
export function countWords(counts) {
  return [
    counts.met ? `${counts.met} met` : null,
    counts.accepted ? `${counts.accepted} accepted` : null,
    counts.missed ? `${counts.missed} missed` : null,
    counts.unknown ? `${counts.unknown} could not be checked` : null,
    counts.none ? `${counts.none} not checked yet` : null,
  ].filter(Boolean).join(', ') || 'no scenarios';
}

/** The fix rounds of the last review, how it stopped, and the round that runs now. */
export function roundsBlock(vs, ctx, { onStop } = {}) {
  const v = vs.verdicts;
  const rounds = v?.rounds ?? [];
  const running = ctx.live?.round;
  if (!rounds.length && !v?.stopped && !running) return null;
  return h('div.vd-rounds',
    rounds.length ? h('ol', rounds.map((r) => h('li', h('b', `Round ${r.n}`),
      h('span', `${r.scenarios.length ? `${plural(r.scenarios.length, 'missed scenario')} went back` : 'The failed checks went back'} to a builder${r.by && r.by !== 'playout' ? `, sent by ${r.by}` : ''}. ${r.ok ? 'It finished.' : 'It did not finish.'}`)))) : null,
    running ? h('p.vd-now', h('i.job-dot'), `Round ${running.n} is running.`, onStop ? h('button.btn.sm', { type: 'button', onclick: onStop }, 'Stop') : null) : null,
    v?.stopped && !running ? h('p.vd-stop', STOPPED[v.stopped]?.(rounds.length) ?? '') : null);
}

/** Every verdict of the slice, those that need a person first. */
export function verdictList(vs, ctx) {
  const order = (x) => (x.needs ? 0 : x.shown === 'none' ? 1 : 2);
  return h('div.vd-list', [...vs.items].sort((a, b) => order(a) - order(b) || a.n - b.n).map((item) => verdictRow(item, ctx)));
}

/** All missed scenarios that a work order builds, to send back at once. */
export function sendAll(vs, ctx) {
  const missed = vs.items.filter((x) => x.shown === 'missed' && x.orders.length);
  if (missed.length < 2) return null;
  return h('button.btn.sm', { type: 'button', disabled: !ctx.canAct, title: ctx.why ?? undefined, onclick: () => send(missed, ctx) }, `Send all ${missed.length} to a builder`);
}

export { verdictState };

/** Starts the review that sends `ids` back first. Returns true when it started. */
export const sendReview = (startJob, projectId, featureId) => (ids) => startJob(() => api.review(projectId, featureId, { send: ids }));
