// The log in words: one sentence a line, for the Log drawer. Pure: no DOM, no server.

import * as R from '/core/record.js';
import { deviceName } from '/core/targets.js';
import { featureKey } from '../backlog/model.js';
import { long } from '../decide/words.js';
import { flagName } from '../steps/common.js';
import { plural } from '../ui.js';

const quote = (text) => `“${text}”`;
const STAGE_WORDS = { ground: 'how the project is known', research: 'the research', facts: 'the facts', decisions: 'the decisions', layout: 'the layout', plan: 'the work orders' };
const RUN_WORDS = { visual: 'visual directions' };
const VISUAL_WORDS = { accepted: 'Accepted', rejected: 'Rejected', clear: 'Took back the verdict on' };
const ORDER_WORDS = { draft: 'back to draft', waiting: 'as waiting', ready: 'as ready', held: 'as held', done: 'as done' };

/** What happened in one line of the log, as a sentence without who did it. */
export function logWords(line, record, settings = {}) {
  const args = line.args ?? {};
  const decisions = R.allDecisions(record);
  const title = (id) => decisions.find((d) => d.id === id)?.title ?? id;
  const optionOf = (d, o) => decisions.find((x) => x.id === d)?.options.find((x) => x.id === o)?.name ?? o;
  // An answer in own words is named by the words the line was about, not the words it has now.
  const named = (a) => (a.words ? R.ownName(a.words) : optionOf(a.decision, a.option));
  const fact = R.allFacts(record).find((f) => f.id === args.fact);
  const answer = () => `${quote(fact?.answers.find((a) => a.id === args.answer)?.label ?? args.answer)} for ${quote(fact?.q ?? args.fact)}`;
  const comment = (id) => record.comments.find((c) => c.id === id);
  const about = (c) => (c ? R.aboutWords(record, c) : 'something no longer here');
  const version = (id, which) => comment(id)?.versions.find((v) => v.id === which)?.name ?? which;
  const order = (id) => {
    const i = R.planOrders(record).findIndex((o) => o.id === id);
    return i < 0 ? 'a work order' : `${featureKey(record.title)}-${i + 1}`;
  };
  const undone = args.undone?.length ? `, which undid ${args.undone.map((id) => quote(title(id))).join(', ')}` : '';
  const back = args.took_back ? '. The hand-off was taken back' : '';
  const direction = (id) => quote(record.visual?.options.find((o) => o.id === id)?.name ?? id);
  const lineName = (id) => (R.conventionLines(record).find((l) => l.id === id)?.text ?? id).replace(/\.$/, '');

  const words = {
    new: () => 'Started the feature',
    stage: () => `Wrote ${STAGE_WORDS[args.stage] ?? args.stage}${args.linked?.length ? `, linking ${args.linked.map((l) => `${quote(title(l.decision))} to ${l.file}`).join(' and ')}` : ''}${args.dropped?.length ? `${args.linked?.length ? ';' : ','} the link to ${args.dropped.map((l) => l.file).join(' and ')} went with ${args.dropped.length > 1 ? 'decisions' : 'a decision'} no longer drafted` : ''}`,
    'link-decision': () => (args.link ? `Linked ${quote(title(args.decision))} to ${args.link.item} ${args.link.decision}` : `Unlinked ${quote(title(args.decision))} from its backlog question`),
    run: () => `${args.ok === false ? 'A run failed at' : 'Ran'} ${RUN_WORDS[args.stage] ?? args.stage}`,
    'confirm-fact': () => `${line.seat === 'agent' ? 'Assumed' : 'Confirmed'} ${answer()}${undone}`,
    'ask-fact': () => `Asked engineering to price ${answer()}${undone}`,
    choose: () => `Chose ${quote(named(args))} for ${quote(title(args.decision))}${args.note ? `, noting ${quote(args.note)}` : ''}${undone}`,
    'write-own': () => `Answered ${quote(title(args.decision))} in own words: ${quote(R.ownName(args.text ?? ''))}${undone}`,
    'clear-own': () => `Removed the answer in own words to ${quote(title(args.decision))}${args.chosen ? ', so it is open again' : ''}`,
    'note-choice': () => (args.note ? `Noted on ${quote(optionOf(args.decision, args.option))} for ${quote(title(args.decision))}: ${quote(args.note)}` : `Removed the note on ${quote(title(args.decision))}`),
    'estimate-own': () => `Estimated the answer in own words to ${quote(title(args.decision))} at ${long(args.n, settings.unit)}`,
    'deeper-estimate': () => `Estimated ${R.sliceWords(args.slice ?? R.sliceAt(record, line.at))} from the code: ${long(args.minutes, 'agent-time')} of agent time${args.wall != null ? `, ${long(args.wall, 'agent-time')} with ${plural(args.agents, 'agent')}` : ''}`,
    'set-slice': () => `Moved ${quote(title(args.decision))} to slice ${args.slice}${args.with?.length ? `, with ${plural(args.with.length, 'dependent')}` : ''}`,
    'set-thin': () => (args.thin ? `Shipped ${quote(title(args.decision))} thin first` : `Stopped shipping ${quote(title(args.decision))} thin`),
    reprice: () => `Priced ${quote(args.scenario ? lineName(args.scenario) : named(args))} at ${long(args.n, settings.unit)}: ${args.why}`,
    'sign-off': () => `Signed off ${flagName(args.flag).toLowerCase()} on ${quote(optionOf(args.decision, args.option))}`,
    'ask-signoff': () => `Requested sign-off for ${quote(optionOf(args.decision, args.option))}: ${flagName(args.flag).toLowerCase()}`,
    exception: () => `Granted an exception: ${args.why}`,
    'decide-assumption': () => (args.action === 'answer' ? `Answered an assumption that changes the build: ${args.answer}`
      : args.action === 'reopen' ? 'Reopened an assumption that changes the build'
        : 'Accepted an assumption that changes the build as the default'),
    'ask-exception': () => 'Asked engineering for an exception to the slice limit',
    comment: () => `${args.kind === 'question' ? 'Asked about' : 'Commented on'} ${R.subjectWords(record, args.on?.kind, args.on?.ref)}: ${quote(args.text)}`,
    reply: () => `Replied on ${about(comment(args.comment))}`,
    withdraw: () => `Withdrew a comment on ${about(comment(args.comment))}`,
    'add-version': () => `Drafted a version on ${about(comment(args.comment))}`,
    back: () => (args.outcome === 'keep' ? `Backed keeping ${about(comment(args.comment))} as it is` : `Backed ${quote(version(args.comment, args.outcome))}`),
    settle: () => (args.outcome === 'keep' ? `Settled ${about(comment(args.comment))}: kept as it is${back}` : `Settled ${about(comment(args.comment))}: ${quote(version(args.comment, args.outcome))}${back}`),
    'hand-off': () => `Handed off ${R.sliceWords(R.sliceAt(record, line.at))}`,
    accept: () => 'Accepted the slice',
    'return-for-revision': () => `Returned the slice for revision: ${args.why}`,
    'order-state': () => (args.state === 'question' ? `Asked on ${order(args.order)}: ${quote(args.question)}` : `Marked ${order(args.order)} ${ORDER_WORDS[args.state] ?? args.state}`),
    'outside-update': () => {
      if (!args.applied) return `Sent an update on ${order(args.order)} from outside Playout. It changed nothing: ${args.reason}`;
      if (args.status === 'question') return `Asked on ${order(args.order)} from outside Playout: ${quote(args.question)}`;
      return args.status === 'done' ? `Reported ${order(args.order)} done from outside Playout` : `Stopped on ${order(args.order)} outside Playout`;
    },
    'outside-undo': () => `Undid an outside agent's update on ${order(args.order)}`,
    editLayout: () => `Adjusted the layout${back}`,
    'set-targets': () => {
      const added = (args.added ?? []).map(deviceName);
      const removed = (args.removed ?? []).map(deviceName);
      if (added.length && !removed.length) return `Added ${added.join(', ')} to this feature`;
      if (removed.length && !added.length) return `Removed ${removed.join(', ')} from this feature`;
      return `Set targets to ${(args.targets ?? []).map(deviceName).join(', ')}`;
    },
    'ask-target': () => `Asked engineering to price adding ${deviceName(args.target)}`,
    verdicts: () => `Checked the build against the spec: ${[`${args.met ?? 0} met`, `${args.missed ?? 0} missed`, args.unknown ? `${args.unknown} could not be checked` : null].filter(Boolean).join(', ')}`,
    'verdict-call': () => {
      const name = quote(R.scenarios(record, 1).find((s) => s.id === args.scenario)?.title ?? args.scenario);
      if (args.call === 'accept') return `Accepted ${name} as it is: ${args.why}`;
      if (args.call === 'undo') return `Took back the call on ${name}`;
      return `Looked at ${name}: ${args.call}${args.why ? `. ${args.why}` : ''}`;
    },
    'slice-signoff': () => 'Signed off the built slice after walking through its scenarios',
    'next-round': () => `Started the next round: slice ${args.slice}`,
    visual: () => `Proposed ${plural(args.options?.length ?? 0, 'visual direction')}`,
    'review-visual': () => `${VISUAL_WORDS[args.verdict] ?? args.verdict} the visual direction ${direction(args.option)}`,
    'follow-up': () => (args.date ? `Set the follow-up date to ${args.date}` : 'Cleared the follow-up date'),
    restore: () => `Restored the point: ${logWords(args.point ?? { op: 'new' }, record, settings)}`,
  };
  const closed = args.closed?.length ? `. ${plural(args.closed.length, 'comment')} closed with it` : '';
  return `${(words[line.op] ?? (() => line.op))()}${closed}`;
}

/** Whether a line changed the choices (their notes too) or cuts: the points of the log there is something to restore to. */
export const isPoint = (line) => ['choose', 'write-own', 'clear-own', 'note-choice', 'set-slice', 'set-thin', 'settle', 'restore'].includes(line.op)
  || (['confirm-fact', 'ask-fact'].includes(line.op) && Boolean(line.args?.undone?.length));
