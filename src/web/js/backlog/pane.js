// The right pane of the list: the slice and what to do next, or the selected work order in full.

import { holds as seatHolds } from '../../../core/seats.js';
import { asSentence } from '/core/legible.js';
import { aboutWords, settingsForSlice, templateMissing } from '/core/record.js';
import { orderAnswers } from '/core/render.js';
import { clear, clock, dialog, h, icon, plural, prose, relTime, seatName } from '../ui.js';
import { engineeringRefsForOrder, openedBeforePinning } from '/core/engineering-refs.js';
import { agentsState, flagName, poseText, providerName } from '../steps/common.js';
import { buildsFor } from './files.js';
import { agentWords } from '../assist/agent.js';
import { checkCommands, commandText, isOwner, kbd, startingCrew } from './commands.js';
import { STATES, amount, buildSet, num, openOrders, waitReason, whyNotBuild } from './model.js';
import { glyph, keyChip } from './list.js';
import { money, sliceMeasured } from './runs.js';
import { sliceRuns } from '/core/sizing.js';
import { sliceHasBuild } from '/core/verdicts.js';
import { reviewHeadline } from './review.js';
import { countWords, roundsBlock, sendAll, verdictRow } from './verdicts.js';
import { gapSection } from './gap.js';
import { historySection, lineReports, reportSection, reportSummary } from './reports.js';
import { outsideSection } from './handoff.js';
import { closedReply, replyComposer } from '../reply.js';

const sec = (d, ...children) => h('div.sec', { style: { '--d': d } }, ...children);
const bullets = (items, cls = 'bl-ul') => h(`ul.${cls}`, items.map((t) => h('li', t)));

/** The reason a button is off, with the way to settings when that is where it is fixed. */
export function reason(why, ctx) {
  if (!why) return null;
  return h('small.bl-why', why.text, why.settings ? [' ', h('a.lk', { href: `/p/${encodeURIComponent(ctx.s.project.id)}/settings` }, 'Project settings')] : null);
}

export const primary = (label, run, off) => h('button.btn.pri.wide', { type: 'button', data: { primary: '1' }, disabled: Boolean(off), onclick: run }, label, off ? null : kbd());

// ---------- the slice ----------

export function headline(model, ctx) {
  const { s, live } = ctx;
  const n = plural(model.items.length, 'work order');
  const names = (list) => list.map((x) => x.key).join(', ');
  if (live?.kind === 'build') return ['Building', `${live.finished} of ${live.total} finished. Each row shows what its work order is doing.`];
  const h0 = model.slice.handoff;
  const vs = model.verdicts;
  if (live?.kind === 'review' && vs.built) return ['Checking the build', live.round ? `Round ${live.round.n}: a builder works on what the review missed. Then the checks and the review run again.` : 'Playout runs the checks and holds every scenario against the spec.'];
  switch (model.slice.id) {
    case 'question': return [`${plural(model.questions.length, 'question')} open`, questionText(model)];
    case 'built':
      if (vs.signoff) return ['Signed off', `${vs.signoff.by} signed it off ${relTime(vs.signoff.at)}. Every scenario is met or accepted: ${countWords(vs.counts)}.`];
      if (vs.finished) return ['Built and checked', `${n} done. Every scenario is met or accepted: ${countWords(vs.counts)}.`];
      if (vs.needs.length) return [vs.label.replace(/^./, (c) => c.toUpperCase()), 'Everything is built, but not every scenario is met. Each one below needs a decision.'];
      if (vs.checksFailed) return ['Built, but checks fail', `${vs.label}. The slice is not finished until they pass. See Review.`];
      return ['Every work order is built', vs.stale ? 'Built again since the last review. Run the review to give every scenario a verdict.' : 'Not checked against the spec yet. Run the review to give every scenario a verdict.'];
    case 'drafted': return [`Drafted, ${plural(model.slice.failing.length, 'check')} left`, `Hand-off waits for the ready check. Open: ${model.slice.failing.map((l) => l.label.toLowerCase()).join(', ')}.`];
    case 'ready': return ['Ready to hand off', `The ready check passed. Handing off gives ${n} to engineering.`];
    case 'waiting': return ['Waiting for engineering', `${h0.by} handed it off ${relTime(h0.at)}. An engineer accepts before it is released.`];
    default: return [`Released, ${model.items.length - model.done} to go`, h0.accepted ? `Accepted by ${h0.accepted.by} ${relTime(h0.accepted.at)}.` : `Handed off by ${h0.by}. This team does not ask for a separate acceptance.`];
  }
}

function questionText(model) {
  const asked = model.questions;
  const them = asked.length === 1 ? 'it' : 'them';
  const open = model.items.filter((x) => x.stored !== 'done' && x.stored !== 'question');
  const behind = open.filter((x) => x.askedUpstream.length).length;
  const free = open.some((x) => !x.askedUpstream.length && x.stored !== 'held');
  return [
    `${asked.map((x) => x.key).join(', ')} stopped to ask.`,
    behind ? `${plural(behind, 'order')} ${behind === 1 ? 'waits' : 'wait'} behind ${them}.` : null,
    free ? 'The rest can carry on.' : open.length ? `Nothing else can start until ${asked.length === 1 ? 'it is' : 'they are'} settled.` : null,
  ].filter(Boolean).join(' ');
}

function handoffAction(model, ctx) {
  const seat = ctx.s.me?.seat;
  if (model.slice.id === 'ready') {
    const can = seatHolds(seat, ['product', 'lead']);
    // A slice is handed off as a spec: with the project's template missing there is none.
    if (can && templateMissing(settingsForSlice(ctx.s.view.record, ctx.s.project.settings))) return h('div.bl-act', h('button.btn.sm', { type: 'button', onclick: () => ctx.go('spec') }, 'See the spec'), h('small', 'The spec cannot be written, so nothing can be handed off yet.'));
    return h('div.bl-act', h('button.btn.sm', { type: 'button', disabled: !can, onclick: ctx.handOff }, `Hand off slice ${model.n}`), can ? null : h('small', 'Product hands off.'));
  }
  if (model.slice.id === 'waiting') {
    if (ctx.s.view.record.profilePendingCorrection?.status === 'pending') {
      return h('div.bl-act', h('span', 'Waiting for profile correction'),
        h('a.lk', { href: `/p/${encodeURIComponent(ctx.s.project.id)}/settings/profile` }, 'Open Project profile'));
    }
    const can = seatHolds(seat, ['engineering', 'lead']);
    return h('div.bl-act', h('button.btn.sm', { type: 'button', disabled: !can, onclick: ctx.accept }, 'Accept the slice'), can ? null : h('small', 'An engineer accepts.'));
  }
  if (model.slice.id === 'drafted') return h('div.bl-act', h('button.btn.sm', { type: 'button', onclick: () => ctx.go('spec') }, 'See the ready check'));
  return null;
}

/** What agents will work with here: the repository, the check commands and the agent a build runs on. */
export function setupSection(ctx, d) {
  const { s } = ctx;
  const settings = s.project.settings;
  const commands = checkCommands(settings);
  const agent = agentsState(s.providers, settings, 'build');
  // The crew last sent with a build is the one the next build starts from (the build dialog can change it).
  const crew = settings.crew?.lead ? startingCrew(settings) : null;
  const ready = (a) => !s.providers || s.providers.some((p) => p.id === a?.provider && p.available);
  const line = (ok, name, value) => h(`li${ok ? '.ok' : ''}`, h('i.agent-dot'), h('b', name), value);
  return sec(d, h('h4', 'What a build uses'),
    h('ul.bl-setup',
      line(s.project.hasRepo, s.project.folders?.length > 1 ? 'Folders' : 'Folder', s.project.hasRepo
        ? h('span', s.project.folders.filter((f) => f.found).map((f) => h('code', { title: f.dir }, f.label)))
        : h('span', 'none')),
      line(commands.length > 0, 'Checks', commands.length ? h('span', commands.map((c) => h('code', { title: c.name }, commandText(c)))) : h('span', 'none')),
      crew
        ? [line(ready(crew.lead), 'Lead', h('code', agentWords(crew.lead, s.providers))),
          ...crew.builders.map((b, i) => line(ready(b), `Builder ${i + 1}`, h('span', h('code', agentWords(b, s.providers)), h('small.bl-setup-use', `for ${b.use}`)))),
          line(true, 'At once', h('code', plural(crew.at_once, 'agent')))]
        : line(agent.ok, 'Agent', h('code', [agent.routed ? providerName(agent.routed) : agent.route.provider, agent.route.model, agent.route.effort].filter(Boolean).join(' · ')))),
    !s.project.hasRepo || !commands.length ? h('p.bl-setup-note', 'A build needs a folder and check commands. ', h('a.lk', { href: `/p/${encodeURIComponent(s.project.id)}/settings` }, 'Project settings')) : null);
}

export function summaryPane(model, ctx) {
  const { s, live, gate } = ctx;
  const settings = s.project.settings;
  const [title, text] = headline(model, ctx);
  const ready = model.items.filter((x) => x.state === 'ready');
  const waiting = model.items.filter((x) => x.state === 'waiting');
  const onFile = waiting.filter((x) => x.openBlockers.length && x.openBlockers.every((b) => b.file)).length;
  const open = openOrders(model);
  const rv = ctx.files.review;
  const chain = model.chain.ids.map((id) => model.byId.get(id).key);

  return [
    sec(0, h('div.sec-k', h('span', `Slice ${model.n}`), h('span.tag', `${model.inflight} in flight`)), h('h3', title), h('p', text), live ? null : handoffAction(model, ctx)),
    specSection(model, ctx),
    reportSummary(model, ctx, 1),
    sec(1, h('h4', live ? 'Ready after this' : 'Can start now'),
      ready.length
        ? h('ul.bl-mini', ready.map((x) => h('li', h('button', { type: 'button', onclick: () => ctx.open(x.id) }, h('code', x.key), h('b', x.order.title), h('em', amount(settings, x.order.est))), x.person ? h('small', 'A person first') : null)))
        : h('p', model.done === model.items.length ? 'Nothing is left to start.' : live ? 'Nothing new until this build ends.' : 'Nothing. See what is held or asked.'),
      waiting.length ? h('p.bl-after', `${plural(waiting.length, 'order')} ${waiting.length === 1 ? 'waits' : 'wait'}${onFile ? `, ${onFile} only because of a shared file` : ''}. `, h('button.lk', { type: 'button', onclick: () => ctx.view('waiting') }, 'See why')) : null),
    sec(2, h('h4', 'How long it takes'),
      h('ul.kv',
        h('li', h('b', `${amount(settings, model.days)} end to end`), `, against ${amount(settings, model.sum)} one after another.`),
        chain.length > 1 ? h('li', h('b', `The longest chain is ${amount(settings, model.chain.days)}`), `: ${chain.length} orders from ${chain[0]} to ${chain.at(-1)}. No number of agents finishes sooner than that.`) : null,
        h('li', h('b', 'One work order per scenario.'), ` ${model.items.filter((x) => x.order.kind === 'scenario').length} build a scenario, ${model.items.filter((x) => x.order.kind === 'enabling').length} lay a foundation.`))),
    setupSection(ctx, 3),
    sec(4, h('h4', 'Measured so far'),
      h('ul.kv',
        sliceMeasured(s.view.record, () => ctx.view('runs')),
        h('li', rv ? reviewHeadline(rv, s.view.record) : ctx.files.errors.review ? 'The last review could not be read.' : 'Not reviewed yet.', ' ', h('button.lk', { type: 'button', onclick: () => ctx.view('review') }, 'Review')))),
    sec(5, h('h4', 'Files'),
      h('div.bl-links',
        h('button.lk', { type: 'button', onclick: ctx.downloadBacklog }, 'Download backlog.json'),
        ctx.files.has('out/spec.md') ? h('a.lk', { href: ctx.files.url('out/spec.md'), target: '_blank', rel: 'noopener' }, 'The spec') : null,
        ctx.files.has('out/slice.feature') ? h('a.lk', { href: ctx.files.url('out/slice.feature'), target: '_blank', rel: 'noopener' }, '.feature') : null,
        isOwner(s.me) ? h('button.lk', { type: 'button', onclick: ctx.export }, 'Export the files') : null),
      isOwner(s.me) && !live ? h('p.bl-after', 'Did the slice change? ', h('button.lk', { type: 'button', onclick: ctx.planAgain }, 'Plan again')) : null),
    h('div.sec-act',
      model.done === model.items.length
        ? primary('Review the build', ctx.review, gate.review)
        : ctx.picking && open.orders.length
          // The bar under the list builds what is selected; this one builds everything open, and says so.
          ? h('button.btn.wide', { type: 'button', disabled: Boolean(gate.build), onclick: () => ctx.build(null, open) }, `Build all ${plural(open.orders.length, 'open order')}`)
          : primary(live?.kind === 'build' ? 'Building' : open.orders.length ? `Build ${plural(open.orders.length, 'open order')}` : 'Nothing to build yet', () => ctx.build(null, open), gate.build || !open.orders.length),
      // Offered beside the build only once the slice has one (PL-135): a freshly planned slice has nothing to review.
      model.done === model.items.length || !sliceHasBuild(s.view.record) ? null : h('button.btn.wide', { type: 'button', disabled: Boolean(gate.review), onclick: ctx.review }, 'Review the build'),
      reason(model.done === model.items.length ? gate.review : gate.build, ctx)
        ?? (ctx.picking && model.done !== model.items.length ? h('small', `${plural(ctx.picking, 'order')} selected. The bar under the list builds only ${ctx.picking === 1 ? 'that one' : 'those'}.`) : null)
        ?? (open.left.length && !live ? h('small', !open.orders.length && model.questions.length ? `Settle the question on ${model.questions.map((x) => x.key).join(', ')} first.` : `${open.left.map((x) => x.key).slice(0, 4).join(', ')}${open.left.length > 4 ? ' and more' : ''} ${open.left.length === 1 ? 'stays' : 'stay'}: a person first, held, asked, or waiting on one of those.`) : null)),
  ];
}

/** After a build: how the scenarios came out against the spec, and the ones that need a person. */
function specSection(model, ctx) {
  const vs = model.verdicts;
  if (!vs.built && !vs.verdicts) return null;
  const v = ctx.verdicts;
  return sec(1, h('h4', 'Against the spec'),
    h('p', vs.verdicts ? `${countWords(vs.counts)}.` : 'No verdicts yet.', ' ', h('button.lk', { type: 'button', onclick: () => ctx.view('review') }, 'Open Review')),
    vs.needs.length ? h('div.vd-list', vs.needs.map((item) => verdictRow(item, v))) : null,
    sendAll(vs, v),
    roundsBlock(vs, v, { onStop: ctx.stop }));
}

// ---------- one work order ----------

function question(item, model, ctx) {
  const { s } = ctx;
  const record = s.view.record;
  const comment = record.comments.filter((c) => c.on.kind === 'order' && c.on.ref === item.id && c.state === 'open').at(-1);
  const seat = s.me?.seat;
  const backs = (outcome) => (outcome === 'keep' ? 'keep the choice' : comment.versions.find((v) => v.id === outcome)?.name ?? outcome);
  const both = comment && comment.backing.product && comment.backing.product === comment.backing.engineering;
  const mine = comment?.backing[seat];
  return h('div.sec.bl-qsec', { style: { '--d': 1 } },
    h('h4', 'The question'),
    prose(item.question, 'bl-qtext'),
    comment ? [
      h('p.bl-qby', `${comment.author} asked ${relTime(comment.at)}. It holds this order and what waits for it. `, h('button.lk', { type: 'button', onclick: () => ctx.openThread(comment.id) }, 'Open it')),
      comment.replies.length ? h('ul.bl-thread', comment.replies.map((r) => h('li', h('b', r.author), h('span', ` ${seatName(r.seat).toLowerCase()}, ${relTime(r.at)}`), h('p', r.text)))) : null,
      replyComposer(ctx, comment.id, { wrapper: 'bl-reply-box', field: 'textarea.ta.bl-reply', label: 'Reply to the question', placeholder: 'Reply to the agent', maxLength: 4000 }),
      h('p.bl-after', h('b', 'Answering is product’s call.'), item.decision ? ' Reopen the decision to change it, or keep it as it is.' : ' Settle it once both seats agree.'),
      item.decision ? h('div.bl-act', h('button.btn.sm', { type: 'button', onclick: () => ctx.go('decide') }, 'Reopen the decision', icon('arrow'))) : null,
      h('dl.bl-backs',
        h('dt', 'Product backs'), h('dd', comment.backing.product ? backs(comment.backing.product) : 'nothing yet'),
        h('dt', 'Engineering backs'), h('dd', comment.backing.engineering ? backs(comment.backing.engineering) : 'nothing yet')),
      h('div.bl-act',
        h('button.btn.sm', { type: 'button', disabled: !seatHolds(seat, ['product', 'engineering']) || mine === 'keep', onclick: () => ctx.actions.applyOp('back', comment.id, 'keep') }, mine === 'keep' ? 'You back keeping it' : 'Back keeping the choice'),
        h('button.btn.sm', { type: 'button', disabled: !both, onclick: () => ctx.actions.applyOp('settle', comment.id) }, 'Settle and release')),
      seat === 'lead' ? h('p.bl-after', 'A backing counts for one seat. Switch to product or engineering to back.') : null,
    ] : h('p.bl-qby', 'No open thread holds this question.'));
}

/** The question closed while a reply was being written: the thread takes no more replies, the draft stays copyable. */
export function closedQuestion(item, ctx) {
  // The newest closed question that still holds a draft: an older one can keep its draft after a later question closes.
  const closed = ctx.s.view.record.comments.filter((c) => c.on.kind === 'order' && c.on.ref === item.id && c.kind === 'question' && c.state !== 'open').reverse();
  let comment, unsent;
  for (comment of closed) if ((unsent = closedReply(ctx, comment.id))) break;
  if (!unsent) return null;
  const backers = [...new Set(Object.values(comment.backedBy ?? {}).filter(Boolean))].join(' and ');
  const how = comment.state === 'settled' ? `${backers || 'Product and engineering'} settled it`
    : comment.state === 'withdrawn' ? `${comment.closed?.by ?? comment.author} withdrew it` : 'It no longer applies';
  return h('div.sec.bl-qsec', { style: { '--d': 1 } }, h('h4', 'The question'),
    prose(comment.text, 'bl-qtext'),
    h('p.bl-qby', `${how}, so it takes no more replies. `, h('button.lk', { type: 'button', onclick: () => ctx.openThread(comment.id) }, 'Open it')),
    unsent);
}

/** Questions on this order that were settled: what its builder is told, in the order file and the Copy text. */
function answered(item, record) {
  const answers = orderAnswers(record, item.id);
  if (!answers.length) return null;
  return sec(1, h('h4', 'Answered'), answers.map((a) => h('p', a)),
    h('p.bl-after', 'The work order file and the Copy text carry this answer to its builder.'));
}

function lastBuild(item, ctx) {
  // Work orders are the slice's: an earlier slice's order of the same id is not this one.
  const reports = buildsFor(ctx.files.builds, item.id, ctx.s.view.record);
  const runs = sliceRuns(ctx.s.view.record).filter((r) => ['build', 'fix'].includes(r.stage) && /^orders: /.test(r.note ?? '') && r.note.slice(8).split(', ').includes(item.id));
  const report = reports[0];
  const run = runs.at(-1);
  if (!report && !run) return null;
  const reply = report?.reply;
  const shared = run ? run.note.slice(8).split(', ').length : 1;
  return sec(8, h('h4', runs.length > 1 ? `Last of ${runs.length} builds` : 'The build'),
    run ? h('dl.bl-facts',
      h('dt', 'Result'), h('dd', run.ok ? 'Built' : reply?.questions?.length ? 'Asked a question' : 'Not finished'),
      h('dt', 'Time'), h('dd.mono', clock(run.ms)),
      h('dt', 'Tokens'), h('dd.mono', (run.usage?.total ?? 0).toLocaleString('en-US')),
      run.cost_usd != null ? [h('dt', 'Cost'), h('dd.mono', money(run.cost_usd))] : null,
      h('dt', 'Agent'), h('dd.mono', [run.provider, run.model, run.effort].filter(Boolean).join(' · ')),
      shared > 1 ? [h('dt', 'Shared'), h('dd', `One call for ${shared} work orders`)] : null) : null,
    reply ? [
      h('p.bl-said', reply.summary),
      reply.checks?.length ? h('ul.bl-ran', reply.checks.map((c) => h(`li${c.ok ? '.ok' : ''}`, h('i', c.ok ? 'passed' : 'failed'), h('code', c.cmd), c.note ? h('small', c.note) : null))) : null,
      // What Playout ran itself, each in its folder, and the changed folders no check covers (PL-029).
      report.checks?.length || report.uncovered?.length ? h('ul.bl-ran', [
        ...(report.checks?.at(-1) ?? []).map((c) => h(`li${c.ok ? '.ok' : ''}`, h('i', c.not_run ? 'not run' : c.ok ? 'passed' : 'failed'), h('code', c.cmd), h('small', `Playout ran it${c.folder ? ` in ${c.folder}` : ''}`))),
        ...(report.uncovered ?? []).map((label) => h('li', h('i', 'not covered'), h('code', label), h('small', 'Changed, and no check runs in this folder'))),
      ]) : null,
      reply.choices?.length ? [h('h5', 'Choices the agent made'), bullets(reply.choices.map((c) => `${c.what}: ${c.why}`))] : null,
      reply.files?.length ? ctx.fold({ key: `files:${item.id}`, cls: 'bl-more-d', summary: plural(reply.files.length, 'file changed', 'files changed'), body: () => bullets(reply.files, 'bl-files') }) : null,
    ] : run?.errors?.length ? h('p.bl-said', run.errors.at(-1)) : null);
}

export function orderFile(item, ctx) {
  const path = `out/orders/${item.id}.md`;
  const exists = ctx.files.has(path);
  // The file Playout could not write again says what an earlier plan said (PL-169).
  const stale = ctx.s.feature?.ordersOutOfDate?.find((o) => o.order === item.id);
  return sec(9, h('h4', 'Work order file'),
    stale ? h('p.bl-warn', h('b', 'Out of date. '), `Playout could not write it again. ${asSentence(stale.why)} Copy this order to hand over its current text, or export again once that is fixed.`) : null,
    exists
      ? [h('p.bl-path', h('code', path)),
        h('div.bl-act',
          h('button.btn.sm', { type: 'button', onclick: () => ctx.readOrder(item, path) }, icon('doc'), 'Read'),
          h('a.btn.sm', { href: ctx.files.url(path), target: '_blank', rel: 'noopener' }, 'Open')),
        h('p.bl-after', 'As last written to the feature folder. ', isOwner(ctx.s.me) ? h('button.lk', { type: 'button', onclick: ctx.export }, 'Export the files') : null)]
      : [stale ? null : h('p', 'Not written yet.'), isOwner(ctx.s.me) ? h('div.bl-act', h('button.btn.sm', { type: 'button', onclick: ctx.export }, 'Export the files')) : null]);
}

/** Engineering's way to stop a released work order with a question, as a coding agent does. */
function stopAndAsk(item, model, ctx) {
  const { s } = ctx;
  if (!model.slice.released || !seatHolds(s.me?.seat, ['engineering', 'lead']) || ['question', 'done'].includes(item.stored)) return null;
  // Holding an order is the owner's. Anyone else's question goes on the work order and holds nothing.
  const holds = isOwner(s.me);
  const key = `ask:${item.id}`;
  const field = h('input.in.bl-reply', { value: ctx.drafts.get(key) ?? '', maxLength: 4000, attrs: { placeholder: 'What is unclear in this scenario?', 'aria-label': `Ask product a question about ${item.order.title}` } });
  field.addEventListener('input', () => ctx.drafts.set(key, field.value));
  return sec(4, h('h4', 'Stop and ask'),
    h('form.bl-ask.compose', { onsubmit: (e) => { e.preventDefault(); if (!field.value.trim()) { field.focus(); return; } ctx.ask(item, field.value.trim(), holds, key); } },
      field, h('button.send', { type: 'submit', title: 'Ask', attrs: { 'aria-label': 'Ask' } }, icon('arrow-up'))),
    h('p.bl-after', holds ? 'A harness asks the same way. The question goes to the decision, not to a chat'
      : 'Only the person running Playout can hold an order. Your question goes on the work order, not to a chat.'));
}

function engineeringStop(item, model, ctx) {
  const record = ctx.s.view.record;
  const stop = record.orders[item.id];
  const canEngineer = seatHolds(ctx.s.me?.seat, ['engineering', 'lead']);
  const ref = engineeringRefsForOrder(record, item.order)[0];
  const change = (resolving) => {
    const field = h('textarea.ta', { rows: 3, maxLength: 500 });
    const label = resolving ? 'How did engineering resolve it?' : 'What question is blocking this work order?';
    dialog({
      title: resolving ? 'Resolve engineering stop' : 'Stop for engineering',
      body: h('label.field', h('span.lbl', label), field),
      actions: [{ label: 'Cancel' }, {
        label: resolving ? 'Resolve stop' : 'Stop work order', primary: true,
        on: async () => {
          const text = field.value.trim();
          if (!text) { field.focus(); throw new Error(label); }
          const input = resolving ? { resolution: text } : { question: text, ...(ref ? { refId: ref.id } : {}) };
          const op = resolving ? 'resolveEngineeringStop' : 'raiseEngineeringStop';
          return (await ctx.actions.applyOp(op, item.id, input)) ? true : null;
        },
      }],
    });
  };

  if (stop?.kind === 'engineering' && stop.state === 'question') {
    return sec(1, h('h4', `Waiting for ${stop.owner}`), h('p', stop.question),
      canEngineer ? h('button.btn.sm', { type: 'button', onclick: () => change(true) }, 'Resolve engineering stop') : null);
  }
  if (!model.slice.released || !isOwner(ctx.s.me) || !canEngineer || ['question', 'done'].includes(item.stored)) return null;
  return sec(4, h('button.btn.sm', { type: 'button', onclick: () => change(false) }, 'Stop for engineering'));
}

/**
 * The engineering records an order works under, a gap child's pinned parent records with them, each with its owner
 * (PL-177). A gap opened before Playout pinned them (PL-076) says it follows today's settings.
 */
export function engineeringRecords(item, ctx) {
  const record = ctx.s.view.record;
  const refs = engineeringRefsForOrder(record, item.order);
  const unpinned = openedBeforePinning(record);
  if (!refs.length && !unpinned) return null;
  return sec(4, h('h4', 'Engineering records'),
    unpinned ? h('p.bl-warn', h('b', 'Today’s settings. '), 'This gap was opened before Playout kept its parent release’s engineering records, so it follows today’s engineering settings. If one conflicts with the released parent, stop for engineering instead of following it.') : null,
    refs.length ? h('ul.bl-ul',refs.map((r) => h('li',
      h('b', r.title || r.question),
      ` · owned by ${r.owner || 'Unassigned'} · ${r.status === 'decided' ? 'decided' : 'open'}${'pinnedId' in r ? ' · from the parent release' : ''} `,
      h('code', r.id)))) : null);
}

export function orderPane(item, model, ctx) {
  const { s, gate, live } = ctx;
  const settings = s.project.settings;
  const record = s.view.record;
  const layout = record.stage.layout;
  const parts = item.order.parts.map((id) => layout?.parts.find((p) => p.id === id) ?? { id });
  const screens = item.order.screens.map((id) => layout?.screens.find((x) => x.id === id)).filter(Boolean);
  const found = new Map((ctx.files.review?.parts?.list ?? []).map((p) => [p.id, p.found]));
  const commands = checkCommands(settings);
  const signed = (item.scenario?.flags ?? []);
  const beside = item.parallel.map((id) => model.byId.get(id)).filter((x) => x.stored !== 'done');
  const unlocks = model.items.filter((x) => x.blockedBy.some((b) => b.id === item.id));
  const why = whyNotBuild(model, item);
  const set = buildSet(model, [item.id]);
  const owner = isOwner(s.me);
  const busy = Boolean(live) || s.job?.state === 'running';

  const blockerRows = item.blockedBy.map((b) => {
    const other = model.byId.get(b.id);
    const r = waitReason(model, item, b);
    return h(`li${other.stored === 'done' ? '.done' : ''}`,
      h('div.bl-wh', glyph(other.state), keyChip(other, ctx.open), h('b', other.order.title)),
      h('p', r.text, other.stored === 'done' ? ' It is done.' : ''),
      r.then ? h('blockquote', h('i', 'Then'), r.then) : null,
      r.file ? h('code', r.file) : null);
  });

  return [
    sec(0, h('div.sec-k', h('span', `Work order ${item.key}`), h('span.bl-stag', glyph(item.state), STATES[item.state].name)),
      h('h3', item.order.title), h('p', item.order.goal), h('p.bl-slug', h('code', item.id), ` · ${amount(settings, item.order.est)}`)),
    record.orders[item.id]?.kind === 'engineering' ? null : item.question ? question(item, model, ctx) : closedQuestion(item, ctx),
    answered(item, record),
    item.comments.length ? sec(1, h('h4', item.comments.length > 1 ? 'Open comments' : 'Open comment'),
      item.comments.map((c) => h('div.bl-cm', h('p', c.text), h('p.bl-after', `${c.author} on ${aboutWords(record, c)} `, h('button.lk', { type: 'button', onclick: () => ctx.openThread(c.id) }, 'Open the thread')))),
      h('p.bl-after', h('button.lk', { type: 'button', onclick: () => ctx.go('spec') }, 'Read it in the spec'))) : null,
    outsideSection(item, ctx, 1),
    reportSection(item, ctx, 1),
    sec(1, h('h4', 'Scenario'),
      item.scenario ? [
        h('dl.bl-gwt', ...['given', 'when', 'then'].flatMap((k) => [h('dt', k[0].toUpperCase() + k.slice(1)), h('dd', item.scenario[k], lineReports(ctx, item, k, item.scenario[k]))])),
        item.scenario.kind === 'settled'
          ? h('p.bl-after', `By convention: ${item.scenario.source}.`)
          : h('p.bl-after', 'Chosen: ', h('b', item.choice), '. ', h('button.lk', { type: 'button', onclick: () => ctx.go('decide') }, 'Open in Decide')),
        item.scenario.states?.length ? h('ul.bl-states', item.scenario.states.filter((x) => x.how !== 'na').map((x) => h('li', h('i', x.s), h('span', x.text)))) : null,
        orderVerdict(item, model, ctx),
      ] : h('p', item.gone ? `The scenario this order was planned from is no longer in slice ${model.n}. Plan again.` : 'Enabling work. It has no scenario of its own; the orders that wait for it do.')),
    sec(2, h('h4', 'Who can take it'),
      h('p.bl-who', h(`span.bl-own${item.person ? '.p' : ''}`, icon(item.person ? 'seat' : 'agent')),
        item.person ? h('span', h('b', 'A person first'), `, because ${item.personBecause}. A build leaves it, and what waits for it.`) : h('span', h('b', 'A coding agent'), ', or a person.')),
      signed.length ? h('p.bl-after', `The scenario touches ${signed.map(flagName).join(', ').toLowerCase()}.`) : null),
    sec(3, h('h4', 'Waits for'),
      blockerRows.length ? h('ul.bl-waits', blockerRows) : h('p', 'Nothing. It can start first.'),
      unlocks.length ? h('p.bl-after', 'Holds up ', unlocks.map((x) => keyChip(x, ctx.open))) : null),
    sec(4, h('h4', 'Can run beside'),
      beside.length ? h('div.bl-chips', beside.map((x) => keyChip(x, ctx.open))) : h('p', 'Nothing. It runs on its own.'),
      h('p.bl-after', `In the plan: day ${num(item.start)} to ${num(item.end)}, wave ${item.wave}, slot ${item.lane + 1}.`)),
    stopAndAsk(item, model, ctx),
    engineeringStop(item, model, ctx),
    engineeringRecords(item, ctx),
    item.stored === 'done' ? null : gapSection(item, model, ctx, 4),
    sec(5, h('h4', 'Files it touches'), bullets(item.order.touches, 'bl-files'), h('p.bl-after', 'A change outside this list is scope drift.')),
    sec(6, h('h4', 'Done means'), h('ul.bl-done', item.order.done.map((t) => h('li', t, lineReports(ctx, item, 'done', t))))),
    sec(7, h('h4', 'Checks'),
      parts.length ? [h('h5', 'Part ids to place'), h('div.bl-chips', parts.map((p) => h(`span.bl-part${found.has(p.id) ? (found.get(p.id) ? '.found' : '.missing') : ''}`, { title: [p.name, p.built_with, found.has(p.id) ? (found.get(p.id) ? 'found in the source' : 'missing from the source') : null].filter(Boolean).join(' · ') }, p.id)))] : null,
      screens.length ? [h('h5', 'Screens captured'), h('ul.bl-screens', screens.map((x) => h('li', h('b', x.name), h('code', x.route), h('span', x.states.map((t) => poseText(t.target, t.state, s.kits)).join(', ')))))] : null,
      commands.length ? [h('h5', 'Project commands'), bullets(commands.map(commandText), 'bl-files')] : null,
      !parts.length && !screens.length ? h('p.bl-after', 'No part or screen to check. The lines under Done means are the check.') : null),
    item.order.dont.length || item.order.stop.length ? sec(7,
      item.order.dont.length ? [h('h4', 'Do not build'), h('ul.bl-ul', item.order.dont.map((t) => h('li', t, lineReports(ctx, item, 'dont', t))))] : null,
      item.order.stop.length ? [h('h4.bl-gap', 'Stop and ask when'), h('ul.bl-ul', item.order.stop.map((t) => h('li', t, lineReports(ctx, item, 'stop', t))))] : null) : null,
    lastBuild(item, ctx),
    historySection(item, ctx, 8),
    orderFile(item, ctx),
    h('div.sec-act.bl-detail',
      item.stored === 'done'
        ? primary('Review the build', ctx.review, gate.review)
        : primary(set.added.length && !why ? `Build with ${set.added.length} it waits for` : 'Build this order', () => ctx.build(set.orders.map((x) => x.id), set), gate.build || why),
      reason(item.stored === 'done' ? gate.review : why ? { text: why } : gate.build, ctx),
      h('button.btn.wide', { type: 'button', data: { copy: '1' }, title: 'For any coding agent: what it is, where to read, where it stands, and how to report back', onclick: () => ctx.copy({ order: item.id }, item.key) }, 'Copy', h('kbd', '⏎')),
      h('div.bl-acts',
        h('button.btn.sm', { type: 'button', title: 'Comment on this work order (C)', onclick: () => ctx.comment(item) }, 'Comment', h('kbd', 'C')),
        owner && item.stored !== 'done' && item.stored !== 'question'
          ? item.stored === 'held'
            ? h('button.btn.sm', { type: 'button', disabled: busy || item.askedUpstream.length > 0, onclick: () => ctx.setOrder(item, 'release') }, 'Release')
            : h('button.btn.sm', { type: 'button', disabled: busy, onclick: () => ctx.setOrder(item, 'hold') }, 'Hold')
          : null,
        owner && item.stored !== 'question'
          ? item.stored === 'done'
            ? h('button.btn.sm', { type: 'button', disabled: busy, onclick: () => ctx.setOrder(item, 'reopen') }, 'Open it again')
            : h('button.btn.sm', { type: 'button', disabled: busy, onclick: () => ctx.setOrder(item, 'done'), title: 'For work a person built and merged' }, 'Mark done')
          : null,
        h('button.btn.sm.quiet', { type: 'button', onclick: ctx.close }, 'Close', h('kbd', 'Esc')))),
  ];
}

// ---------- a scenario that has no work order here: nothing to build, or slice 2 ----------

/** The verdict on an order's scenario, once it is built. */
function orderVerdict(item, model, ctx) {
  if (item.stored !== 'done' && !model.verdicts.verdicts) return null;
  const v = model.verdicts.items.find((x) => x.id === item.order.scenario);
  return v ? h('div.bl-verdict', h('h5', 'Against the spec'), verdictRow(v, ctx.verdicts, { title: false })) : null;
}

export function scenarioPane(model, key, ctx) {
  const later = key.startsWith('s2:');
  const id = key.slice(key.indexOf(':') + 1);
  const s = (later ? model.slice2 : model.without).find((x) => x.id === id);
  if (!s) return null;
  return [
    sec(0, h('div.sec-k', h('span', later ? `Slice ${model.n + 1}` : 'No build work'), h('span.tag', later ? 'already decided' : 'checked at release')),
      h('h3', s.title), h('p', later ? `Decided and priced. It waits until slice ${model.n} ships, or until the team pulls it forward.` : 'This scenario needs nothing built. Somebody checks it when the slice is released.')),
    sec(1, h('dl.bl-gwt', h('dt', 'Given'), h('dd', s.given), h('dt', 'When'), h('dd', s.when), h('dt', 'Then'), h('dd', s.then)),
      s.choice ? h('p.bl-after', 'Chosen: ', h('b', s.choice), '.') : null,
      h('p.bl-after', `${amount(ctx.s.project.settings, s.cost?.n ?? 0)} of work.`)),
    later ? null : (() => {
      const v = model.verdicts.verdicts ? model.verdicts.items.find((x) => x.id === s.id) : null;
      return v ? sec(2, h('h4', 'Against the spec'), verdictRow(v, ctx.verdicts, { title: false })) : null;
    })(),
    h('div.sec-act.bl-detail',
      h('button.btn.wide', { type: 'button', data: { copy: '1' }, title: 'For any coding agent: what it is and where it stands', onclick: () => ctx.copy({ scenario: s.id, ...(later ? { later: true } : {}) }, 'the scenario') }, 'Copy', h('kbd', '⏎')),
      h('button.btn.wide', { type: 'button', onclick: () => ctx.go(later ? 'scope' : 'spec') }, later ? 'Open Scope' : 'Open the spec'),
      h('button.btn.wide.quiet', { type: 'button', onclick: ctx.close }, 'Close')),
  ];
}

export function paintInto(right, nodes) {
  clear(right, nodes);
}
