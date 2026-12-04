// One Given on the dot grid: where a run of scenarios starts, what wrote its words, what put it on the path, and
// each scenario that starts from it. The words a fact wrote open that fact; a scenario opens its decision.
// `given-model.js` says what a Given holds; this file only draws it.

import { h, icon, plural } from '../ui.js';
import { badge } from './threads.js';

const STATE = { confirmed: 'confirmed', assumed: 'assumed', asked: 'asked engineering', proposed: 'not confirmed', chosen: 'chosen' };

/** The comments on the words of a Given: on any decision under it, pinned to its Given. */
export const givenThreads = (record, g) => (record.comments ?? []).filter((c) => c.on.kind === 'decision' && g.ids.includes(c.on.ref) && c.pin?.at === 'given');

/** Where a source opens: a fact in the facts, an earlier choice at its decision. */
const opener = (env, source) => () => (source.kind === 'fact' ? env.openFact(source.id) : env.openDecision(source.id));

/** The Given's words, with each span a fact or a choice wrote as a button to it. */
export function givenWords(env, g) {
  return g.words.map((w) => (w.source
    ? h('button.dc-gv-w', { type: 'button', title: `${w.source.label}: ${w.source.question} ${w.source.answer}`.trim(), onclick: opener(env, w.source) }, w.text)
    : w.text));
}

function sourceCard(env, s, i) {
  return h('button.dc-gv-src', { type: 'button', style: { '--i': i }, onclick: opener(env, s) },
    h('span.dc-gv-k', h('span', s.label), h('span.tag', STATE[s.state] ?? s.state)),
    h('b', s.answer || 'Not answered'),
    s.question ? h('small', s.question) : null,
    h('i.dc-gv-go', icon('arrow')));
}

/** givenCanvas(env, g) → { el }: the canvas for one Given. */
export function givenCanvas(env, g) {
  const record = env.record();
  const threads = givenThreads(record, g);
  const rests = [...g.sources, ...g.because.map((b) => ({ kind: 'decision', id: b.id, label: 'Earlier choice', question: b.title, answer: b.option, state: 'chosen' }))];

  const head = h('header.dc-dh',
    h('div.dc-k',
      h('span', `Given ${g.n} of ${g.of}`),
      h('span.tag', `starts ${plural(g.scenarios.length, 'scenario')}`),
      g.original !== g.text ? h('span.tag', { title: `First written: ${g.original}` }, 'rewritten by a fact') : null,
      badge(threads, { onclick: () => env.openThread(threads.find((c) => c.state === 'open')?.id ?? threads[0]?.id) })),
    h('h2', g.scenarios.length === 1 ? 'Where this scenario starts' : 'Where these scenarios start'),
    h('p.dc-dwhy', g.scenarios.length === 1
      ? 'The scenario below assumes this is true. Change what it rests on and it is rewritten.'
      : 'Every scenario below assumes this is true. Change what it rests on and it is rewritten for all of them.'));

  const card = h('section.card.dc-gw.dc-given.dc-gv-card', h('div.dc-gw-k', 'Given'), h('p', givenWords(env, g)));
  const rest = h('div.dc-gv-rest',
    h('div.dc-gv-h', 'What it rests on'),
    rests.length
      ? h('div.dc-gv-srcs', rests.map((s, i) => sourceCard(env, s, i)))
      : h('p.dc-gv-none', 'No fact or earlier choice wrote these words. The agent wrote them with the decision. Comment on them to change them.'));

  const scenarios = h('div.dc-gv-scn',
    h('div.dc-gv-h', g.scenarios.length === 1 ? 'The scenario that starts here' : `The ${g.scenarios.length} scenarios that start here`),
    h('ol.dc-gv-list', g.scenarios.map((s, i) => h('li', { style: { '--i': i } },
      h('button.dc-gv-s', { type: 'button', data: { step: s.id }, onclick: () => env.openDecision(s.id) },
        h('i.spt-dot', { data: { s: s.then ? 'done' : 'open' } }),
        h('span.dc-gv-st', s.title),
        h('span.dc-gv-l', h('b', 'When '), s.when),
        h('span.dc-gv-l', h('b', 'Then '), s.then ?? h('em', 'Not decided yet')),
        h('span.dc-gv-pick', s.chosen ? h('span.tag', s.chosen) : h('span.tag.ink', 'open'), h('i.dc-gv-go', icon('arrow'))))))));

  const el = h('div.dc-stage.dc-gvs', { data: { d: g.id } }, head, h('div.dc-gvp', h('div.dc-gv-left', card, rest), scenarios));
  return { el };
}
