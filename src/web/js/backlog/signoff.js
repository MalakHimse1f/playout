// Sign-off after a build: the reviewer steps through every built scenario, its screens beside their wireframes,
// then accepts the slice (record.sliceSignoff, core/verdicts.js signoffOf). The walk is kept by the Backlog step
// while its Review page is open: ctx.walk is { i, seen } or null, ctx.walkTo(walk) changes it.
// Once signed off, the slice shows its estimate against what it took and a follow-up date, and offers the next round:
// what waited in slice 2 becomes the slice (core/record.js, startNextRound; record.pastSlices keeps the old one).

import { allDecisions, scenarios } from '/core/record.js';
import { formatMinutes, formatMinutesRange, formatTokenRange, formatTokens, sliceOutcome } from '/core/sizing.js';
import { poseText } from '../steps/common.js';
import { h, plural, relTime } from '../ui.js';
import { countWords, pictureName, verdictList, verdictRow, verdictState } from './verdicts.js';

/** The line on the Review page: the sign-off when there is one, else the way into the walk-through. */
export function signoffLine(vs, ctx) {
  if (vs.signoff) {
    return h('p.bl-p.so-done', h('b', 'Slice accepted. '), `${vs.signoff.by} signed it off ${relTime(vs.signoff.at)}. `,
      h('button.lk', { type: 'button', onclick: () => ctx.walkTo({ i: 0, seen: new Set() }) }, 'See the sign-off'));
  }
  if (!vs.verdicts || vs.stale) return null;
  return h('button.btn.sm', { type: 'button', data: { k: 'so-start' }, onclick: () => ctx.walkTo({ i: 0, seen: new Set([vs.items[0]?.id]) }) }, 'Walk through for sign-off');
}

function picture(path, label, ctx, missing) {
  return h('figure.so-pic',
    h('figcaption', h('b', label)),
    path && ctx.files.has(path)
      ? h('a', { href: ctx.files.url(path), target: '_blank', rel: 'noopener' }, h('img', { src: ctx.files.url(path), alt: label, loading: 'lazy' }))
      : h('p.vd-none', missing));
}

/** Every screen of a scenario: the built app on the left, its wireframe on the right. */
function screens(item, ctx) {
  const list = item.evidence.filter((e) => e.kind === 'screen');
  if (!list.length) return h('p.vd-none', 'No screen shows this scenario, so there is no picture to look at.');
  return list.map((e) => {
    const name = pictureName(e.screen, e.target, e.state);
    return h('div.so-screen',
      h('h3', `${e.where.split(',')[0]}, ${poseText(e.target, e.state, ctx.kits)}`),
      h('div.so-pair',
        picture(e.shot ? `shots/${e.file ?? name}` : null, 'Built screen', ctx, e.note ?? 'No screenshot'),
        picture(`out/wires/${name}`, 'Wireframe', ctx, 'The wireframe is not drawn yet. Run the review again to draw it.')));
  });
}

async function accept(ctx) {
  if (await ctx.actions.applyOp('signOffSlice')) ctx.walkTo({ ...ctx.walk });
}

/** The walk-through page, or the accepted slice once it is signed off. */
export function signoffPage(ctx) {
  const vctx = ctx.verdicts;
  const vs = verdictState(ctx.s.view.record);
  const back = h('button.lk', { type: 'button', onclick: () => ctx.walkTo(null) }, 'Back to the review');
  if (vs.signoff) {
    return [
      h('header.bl-page-h.so-region', h('span.so-k', 'Sign-off'), h('h1', 'Slice accepted'),
        h('p', `${vs.signoff.by} signed it off ${relTime(vs.signoff.at)}, after walking through ${plural(vs.items.length, 'scenario')}.`), back),
      h('section.bl-rv-s', h('h2', 'Scenarios', h('em', countWords(vs.counts))), verdictList(vs, vctx)),
    ];
  }
  const { items } = vs;
  const i = Math.min(ctx.walk.i, items.length - 1);
  const item = items[i];
  if (!item) return [h('header.bl-page-h', h('h1', 'Sign-off'), h('p', 'There is no scenario to walk through.'), back)];
  const seen = ctx.walk.seen;
  const go = (n) => { seen.add(items[n].id); ctx.walkTo({ i: n, seen }); };
  const unseen = items.length - items.filter((x) => seen.has(x.id)).length;
  const why = !vs.finished ? `${vs.label}.` : unseen ? `Look at every scenario first: ${plural(unseen, 'scenario')} not seen yet.` : null;
  return [
    h('header.bl-page-h.so-region',
      h('span.so-k', 'Sign-off', h('em', `Scenario ${i + 1} of ${items.length}`)),
      h('h1', `Scenario: ${item.title}`),
      h('dl.vd-then', h('dt', 'Then'), h('dd', item.then)),
      back),
    verdictRow(item, vctx, { title: false, evidence: false }),
    h('section.so-screens', screens(item, vctx)),
    h('div.bl-act.so-acts',
      h('button.btn', { type: 'button', data: { k: 'so-prev' }, disabled: i === 0, onclick: () => go(i - 1) }, 'Previous scenario'),
      h('button.btn', { type: 'button', data: { k: 'so-next' }, disabled: i === items.length - 1, onclick: () => go(i + 1) }, 'Next scenario'),
      h('button.btn.pri', { type: 'button', data: { k: 'so-accept' }, disabled: Boolean(why), onclick: () => accept(ctx) }, 'Accept slice'),
      why ? h('small', why) : null),
  ];
}

// ---------- after the sign-off: the outcome, the follow-up date and the next round ----------

/** Which slice this is: the first, or the one after those in record.pastSlices. */
export const sliceNumber = (record) => (record.pastSlices?.length ?? 0) + 1;

/** A scenario with the option it ships, "How history looks: The list way": a thinned one ships twice, thin then full. */
function naming(record) {
  const decisions = new Map(allDecisions(record).map((d) => [d.id, d]));
  return (s) => {
    const option = decisions.get(s.id)?.options.find((o) => o.id === s.option)?.name;
    return option ? `${s.title}: ${option}` : s.title;
  };
}

/** "Dec 20, 2026" for a YYYY-MM-DD date. */
const dayWords = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** The estimate frozen at hand-off beside the time and tokens the slice took. */
function outcomeLines(outcome) {
  const e = outcome?.estimate;
  if (!e?.minutes) return h('p.so-note', 'No estimate was kept when it was handed off, so there is nothing to hold its time and tokens against.');
  const a = outcome.actual;
  return h('dl.so-kv',
    h('dt', 'Estimate'), h('dd', `${formatMinutesRange(e.minutes) || formatMinutes(e.minutes.n)}, ${formatTokenRange(e.tokens)}`),
    h('dt', 'Actual'), h('dd', Number.isFinite(a?.minutes) ? `${formatMinutes(a.minutes)}, ${a.tokens ? `${formatTokens(a.tokens)} tokens` : 'tokens unknown'}` : 'Not measured'));
}

/** The date to ask whether the slice worked: a date field, saved with its button. */
function followUp(sign, ctx) {
  const input = h('input.in', { type: 'date', value: sign.followUp?.date ?? '', data: { k: 'so-date' }, attrs: { 'aria-label': 'Follow-up date' } });
  const save = () => ctx.actions.applyOp('setFollowUp', input.value);
  return h('div.so-follow',
    h('span.so-k', 'Follow-up date'),
    h('div.so-follow-r', input, h('button.btn.sm', { type: 'button', data: { k: 'so-date-save' }, onclick: save }, 'Save date')),
    h('small', sign.followUp ? `Saved. On ${dayWords(sign.followUp.date)}, ask whether it worked.` : 'The day to ask whether it worked.'));
}

/** A completed slice: signed off, its estimate against what it took, its follow-up date. */
function completed(n, sign, outcome, ctx) {
  return h('section.so-region.so-slice', { data: { k: 'so-done' } },
    h('span.so-k', `Slice ${n}`, h('em', 'Signed off')),
    h('p.so-note', `${sign.by} signed it off ${relTime(sign.at)}.`),
    outcomeLines(outcome),
    followUp(sign, ctx));
}

/** Under the sign-off on the Review page: the completed slice beside what comes next. */
export function nextRound(vs, ctx) {
  if (!vs.signoff) return null;
  const record = ctx.s.view.record;
  const n = sliceNumber(record);
  const later = scenarios(record, 2);
  const name = naming(record);
  const start = async () => { if (await ctx.actions.applyOp('startNextRound')) ctx.view('all'); };
  return h('div.so-next',
    completed(n, vs.signoff, sliceOutcome(record), ctx),
    h('section.so-region.so-slice',
      h('span.so-k', 'Up next'),
      h('h3', `Slice ${n + 1}`),
      later.length
        ? [h('p.so-note', `${plural(later.length, 'scenario')} ${later.length === 1 ? 'waits' : 'wait'}, already decided.`),
          h('ul.so-list', later.map((s) => h('li', name(s)))),
          h('button.btn.pri', { type: 'button', data: { k: 'so-next-round' }, onclick: start }, 'Start next round')]
        : h('p.so-note', 'Nothing waits in a later slice.')));
}

/** The slice a round opened, before it is planned: the code summary with what was built, and what changes. */
export function nextSlice(record) {
  const past = record.pastSlices?.at(-1);
  if (!past) return null;
  const built = new Set(past.built.map((b) => `${b.id}/${b.option}`));
  const changes = scenarios(record, 1).filter((s) => !built.has(`${s.id}/${s.option ?? null}`));
  const ground = record.stage.ground;
  const name = naming(record);
  return h('section.so-next.so-opened', { data: { k: 'so-opened' } },
    h('section.so-region.so-slice',
      h('span.so-k', `Slice ${past.n + 1}`, h('em', 'Current code summary')),
      ground?.footing_line ? h('p.so-note', ground.footing_line) : null,
      h('h3', `Built in slice ${past.n}`),
      h('ul.so-list', past.built.map((b) => h('li', name(b))))),
    h('section.so-region.so-slice',
      h('span.so-k', 'Scope'),
      h('h3', `Changes from slice ${past.n}`),
      changes.length ? h('ul.so-list', changes.map((s) => h('li', name(s)))) : h('p.so-note', 'No scenario changes.'),
      h('p.so-note', 'What waits before it can be built is listed below.')));
}

/** The slice before this round, in the right pane: its outcome and follow-up date. */
export function pastSlice(record, ctx) {
  const past = record.pastSlices?.at(-1);
  return past ? h('div.sec', completed(past.n, past.signoff, past, ctx)) : null;
}
