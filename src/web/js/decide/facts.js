// Facts first (spec 7.14): one card per fact, answered in order. A number picks an answer, Enter confirms it.
// An answer that needs engineering is not product's to confirm: product asks engineering to price it.

import * as R from '/core/record.js';
import { deviceName, featureTargetIds, projectTargets } from '/core/targets.js';
import { factTargetEffects, factTargetPicker } from '../targets/picker.js';
import { footingTag, h, icon, plural, relTime, seatName } from '../ui.js';
import { FACT_KIND, effectLine } from './words.js';
import { badge, threadsOn } from './threads.js';

export const isConfirmed = (record, fact) => record.facts[fact.id]?.state === 'confirmed';

/** The fact on screen: the one the person opened, else the first one not confirmed. */
export function currentFact(env) {
  const facts = env.view().facts;
  const record = env.record();
  if (env.ui.factId && facts.some((f) => f.id === env.ui.factId)) return facts.find((f) => f.id === env.ui.factId);
  return facts.find((f) => !isConfirmed(record, f)) ?? null;
}

/** The answer picked on the card: what the person pressed, else what is stored, else what research proposes. */
export function pickedAnswer(env, fact) {
  const id = env.ui.picks[fact.id] ?? env.record().facts[fact.id]?.answer ?? fact.proposed;
  return fact.answers.find((a) => a.id === id) ?? fact.answers[0];
}

/** What the primary action on a fact is, for this seat and this answer. */
export function factAction(env, fact) {
  const seat = env.seat();
  const record = env.record();
  const answer = pickedAnswer(env, fact);
  const entry = record.facts[fact.id];
  if (record.handoff) return { kind: 'locked', label: 'Locked after hand-off' };
  if (seat === 'agent') return { kind: 'none', label: 'Agents assume, people confirm' };
  if (answer.needs_eng) {
    if (seat === 'product') {
      return entry?.state === 'asked' && entry.answer === answer.id
        ? { kind: 'waiting', label: 'Waiting on engineering' }
        : { kind: 'ask', label: 'Ask engineering to price it' };
    }
    return { kind: 'confirm', label: seat === 'lead' ? 'Confirm for engineering' : 'Confirm', alt: seat === 'lead' ? 'ask' : null };
  }
  if (entry?.state === 'confirmed' && entry.answer === answer.id) return { kind: 'keep', label: 'Keep this answer' };
  return { kind: 'confirm', label: entry?.state === 'confirmed' ? 'Change to this answer' : 'Confirm' };
}

/** The canvas of facts: a count, then one card each. */
export function factsCanvas(env) {
  const view = env.view();
  const record = env.record();
  const facts = view.facts;
  const cur = currentFact(env);
  const done = facts.filter((f) => isConfirmed(record, f)).length;
  const words = ['', 'One thing', 'Two things', 'Three things', 'Four things', 'Five things', 'Six things'];
  const lead = done === facts.length
    ? 'Every fact is confirmed. You can still change one until the slice is handed off.'
    : `${words[facts.length] ?? `${facts.length} things`} every decision depends on. The research found an answer for each and says how it knows. Confirm it or correct it. Then the decisions start.`;

  const head = h('header.dc-fhead',
    h('div.dc-count', h('b', String(done)), h('span', `of ${facts.length} facts confirmed`)),
    h('p', lead));

  const list = h('ol.dc-flist', facts.map((fact, i) => {
    const on = cur?.id === fact.id;
    return on ? factCard(env, fact, i) : factRow(env, fact, i);
  }));
  return h('div.dc-facts', head, list);
}

function factRow(env, fact, i) {
  const record = env.record();
  const entry = record.facts[fact.id];
  const isPlatforms = fact.kind === 'platforms' && projectTargets(env.settings()).length > 0;
  const targetNames = isPlatforms ? featureTargetIds(record, env.settings(), R.effects).map(deviceName).join(', ') : null;
  const answer = fact.answers.find((a) => a.id === entry?.answer);
  const label = targetNames || (answer?.label ?? entry?.answer);
  const st = entry?.state === 'confirmed' ? 'done' : entry?.state === 'asked' ? 'asked' : entry?.state === 'assumed' ? 'assumed' : 'next';
  const sub = st === 'done' ? `${label}. ${entry.by}, ${relTime(entry.at)}`
    : st === 'asked' ? `Asked engineering to price “${answer?.label ?? entry.answer}”`
    : st === 'assumed' ? `Assumed by an agent: ${label}`
    : isPlatforms ? targetNames : 'Not confirmed yet';
  const threads = threadsOn(record, 'fact', fact.id);
  return h(`li.dc-frow[data-s=${st}]`, { data: { fact: fact.id } },
    h('button.dc-frow-b', { type: 'button', onclick: () => env.openFact(fact.id) },
      st === 'done' ? h('i.dc-ok', icon('ok')) : h('i.num', String(i + 1)),
      h('span.dc-frow-t', h('small', FACT_KIND[fact.kind] ?? fact.kind), h('b', fact.q), h('span', sub)),
      badge(threads),
      !record.handoff ? h('span.lk', st === 'done' ? 'Change' : 'Open') : null));
}

function factCard(env, fact, i) {
  const record = env.record();
  const entry = record.facts[fact.id];
  const picked = pickedAnswer(env, fact);
  const action = factAction(env, fact);
  const n = fact.answers.length;
  const isPlatforms = fact.kind === 'platforms' && projectTargets(env.settings()).length > 0;
  const shippedCount = isPlatforms ? projectTargets(env.settings()).length : 0;
  const threads = threadsOn(record, 'fact', fact.id);
  const look = env.look();

  const answers = isPlatforms
    ? factTargetPicker(env)
    : h('div.dc-answers', { attrs: { role: 'radiogroup', 'aria-label': fact.q } }, fact.answers.map((a, j) => {
      const on = a.id === picked.id;
      return h(`button.dc-ans${on ? '.on' : ''}`, {
        type: 'button',
        attrs: { role: 'radio', 'aria-checked': String(on) },
        onclick: () => env.pickAnswer(fact.id, a.id),
        ondblclick: () => { env.pickAnswer(fact.id, a.id); env.factPrimary(fact.id); },
      },
      h('i.num', String(j + 1)),
      h('span.dc-ans-t', h('b', a.label), h('span', a.detail)),
      h('span.dc-ans-tags',
        a.id === fact.proposed ? h('span.tag', 'proposed') : null,
        a.needs_eng ? h('span.tag.ink', 'needs engineering') : null,
        entry?.answer === a.id && entry.state === 'confirmed' ? h('span.tag', 'confirmed') : null));
    }));

  const fx = isPlatforms
    ? factTargetEffects(record, env.settings())
    : (picked.effects ?? []).map((e) => effectLine(e, look)).filter(Boolean);
  const sets = h('div.dc-sets',
    h('small', isPlatforms ? 'What these targets set' : `What “${picked.label}” sets`),
    fx.length ? h('ul', fx.map((t) => h('li', t))) : h('p', 'Nothing further down changes with this answer.'));

  const status = entry?.state === 'asked'
    ? h('p.dc-fnote', icon('log'), h('span', `${entry.by} asked engineering to price “${fact.answers.find((a) => a.id === entry.answer)?.label}” ${relTime(entry.at)}. Engineering answers by confirming it.`))
    : entry?.state === 'confirmed'
      ? h('p.dc-fnote', icon('ok'), h('span', `Confirmed by ${entry.by}, ${relTime(entry.at)}.`))
      : entry?.state === 'assumed'
        ? h('p.dc-fnote', h('span', `An agent assumed “${fact.answers.find((a) => a.id === entry.answer)?.label}”. A person confirms or corrects it.`))
        : null;

  const primary = h('button.btn.pri.dc-fgo', {
    type: 'button',
    disabled: ['waiting', 'locked', 'none'].includes(action.kind),
    onclick: () => env.factPrimary(fact.id),
  }, action.label, ['confirm', 'ask', 'keep'].includes(action.kind) ? h('kbd', '⏎') : null);
  const alt = action.alt === 'ask' && !picked.needs_eng ? null : action.alt === 'ask'
    ? h('button.lk', { type: 'button', onclick: () => env.askFact(fact.id, picked.id) }, 'Ask engineering instead') : null;

  return h('li.dc-fc', { data: { fact: fact.id } },
    h('article.card.dc-fcard',
      h('div.card-h',
        h('span.dc-fk', h('i.num', String(i + 1)), FACT_KIND[fact.kind] ?? fact.kind),
        h('span.dc-fk-r', badge(threads, { onclick: () => env.openThread(threads.find((c) => c.state === 'open')?.id) }), h('span.card-m', entry?.state === 'confirmed' ? `confirmed by ${entry.by}` : 'proposed by the research'))),
      h('div.dc-fbody',
        h('h3', fact.q),
        h('div.dc-found', footingTag(fact.footing), h('p', fact.found, fact.ref ? h('code', fact.ref) : null)),
        answers,
        h('p.dc-why', h('b', 'Why the research proposes it. '), fact.why),
        sets,
        status),
      h('div.card-f',
        h('span.card-m', isPlatforms ? (shippedCount > 1 ? `1 to ${shippedCount} switches a device` : '1 target on this project') : n > 1 ? `1 to ${n} picks an answer` : 'One answer was found', isPlatforms ? null : seatHint(env, picked)),
        h('span.dc-ff', alt, primary))));
}

function seatHint(env, answer) {
  const seat = env.seat();
  if (!answer.needs_eng) return null;
  if (seat === 'product') return '. This answer is engineering’s to price.';
  if (seat === 'engineering') return '. You price it by confirming.';
  return null;
}

/** The inspector for a fact: its question, what was found and how it is known, and what each answer sets. */
export function factInspector(env, fact) {
  const record = env.record();
  const facts = env.view().facts;
  const entry = record.facts[fact.id];
  const look = env.look();
  const idx = facts.indexOf(fact);
  const FOOT = {
    read: 'Read from a file in the repository.',
    stated: 'Stated by a person, in the brief or the project files.',
    assumed: 'Assumed. Nothing in the project says so. Confirm it or correct it.',
  };
  return [
    h('div.sec', h('div.sec-k', h('span', `Fact ${idx + 1} of ${facts.length}`), h('span.tag', 'nothing to draw')),
      h('h3', fact.q),
      h('p', 'A decision about the situation, not the screen. Every scenario is written for the answer you confirm.')),
    h('div.sec', { style: { '--d': 1 } }, h('h4', 'How it is known'),
      h('p.dc-ip', fact.found),
      h('div.rs-how', footingTag(fact.footing), h('span', FOOT[fact.footing] ?? '')),
      fact.ref ? h('ul.src', h('li', h('code', fact.ref))) : null),
    h('div.sec', { style: { '--d': 2 } }, h('h4', fact.kind === 'platforms' ? 'What these targets set' : 'What each answer sets'),
      fact.kind === 'platforms' && projectTargets(env.settings()).length > 0
        ? h('ul.kv', factTargetEffects(record, env.settings()).map((t) => h('li', t)))
        : h('ul.dc-ians', fact.answers.map((a) => {
          const fx = (a.effects ?? []).map((e) => effectLine(e, look)).filter(Boolean);
          return h('li', h('b', a.label, a.needs_eng ? h('span.tag.ink', 'needs engineering') : null, a.id === fact.proposed ? h('span.tag', 'proposed') : null),
            h('span', fx.length ? fx.join(' ') : 'Nothing further down changes.'));
        }))),
    h('div.sec', { style: { '--d': 3 } }, h('h4', 'Who answered'),
      h('p', entry ? `${entry.state === 'confirmed' ? 'Confirmed' : entry.state === 'asked' ? 'Asked engineering' : 'Assumed'}: “${fact.kind === 'platforms' && projectTargets(env.settings()).length ? plural(featureTargetIds(record, env.settings(), R.effects).length, 'device') : fact.answers.find((a) => a.id === entry.answer)?.label}”. ${entry.by}, ${relTime(entry.at)}.` : 'Nobody yet.'),
      record.handoff ? h('p', 'Locked: the slice is handed off.') : null),
  ];
}

export { seatName };
