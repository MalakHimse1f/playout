// Settled by convention: the lines nobody has to decide. Scenarios by convention carry Given, When, Then,
// a cost and a source; plain rules carry a sentence and a source. Each is listed so the person can disagree.

import { holds } from '../../../core/seats.js';
import * as R from '/core/record.js';
import { footingTag, h, icon, plural, relTime } from '../ui.js';
import { long, num, range, short } from './words.js';
import { screenName, sourceWords } from '../layout/names.js';
import { badge, stateWord, threadsOn } from './threads.js';

export function settledLines(record) {
  const all = record.stage.decisions?.settled ?? [];
  return { scenarios: all.filter((l) => l.then), rules: all.filter((l) => !l.then), all };
}

/** A line as it ships in slice 1: its Given after the choices, its cost after an engineer's correction. */
function asShipped(record, line) {
  let s = null;
  try { s = R.scenarios(record, 1).find((x) => x.id === line.id && x.kind === 'settled'); } catch { s = null; }
  return { given: s?.given ?? line.given, cost: s?.cost ?? line.cost };
}

export function settledCanvas(env) {
  const record = env.record();
  const unit = env.settings().unit ?? 'days';
  const { scenarios, rules } = settledLines(record);
  const total = env.view().totals?.settled ?? 0;

  const disagree = (line) => h('button.btn.sm.quiet', { type: 'button', onclick: (e) => { e.stopPropagation(); env.commentOn({ kind: 'decision', ref: line.id }, line.text, 'requirement'); } }, 'Disagree');
  const card = (line, i) => {
    const threads = threadsOn(record, 'decision', line.id);
    const { given, cost } = asShipped(record, line);
    return h(`article.card.soft.dc-conv${env.ui.line === line.id ? '.on' : ''}`, {
      style: { '--i': i }, tabIndex: 0, data: { line: line.id }, onclick: () => env.openLine(line.id),
      onkeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.preventDefault(); e.stopPropagation(); env.openLine(line.id); } },
    },
      h('div.dc-conv-h', footingTag(line.footing), h('b', line.text), badge(threads), cost ? h('span.dc-cost', { title: cost.basis ?? '' }, short(cost.n, unit)) : null),
      h('pre.gkb.dc-gwt', h('b', 'Given '), given, '\n', h('b', 'When  '), line.when, '\n', h('b', 'Then  '), line.then),
      h('div.dc-conv-f', h('span.card-m', { title: sourceWords(record, line.source) }, `${record.prices[line.id] ? `Priced by ${record.prices[line.id].by}. ` : ''}Source: ${sourceWords(record, line.source)}`), disagree(line)));
  };
  const rule = (line) => {
    const threads = threadsOn(record, 'decision', line.id);
    return h(`div.rw.dc-rule${env.ui.line === line.id ? '.on' : ''}`, { data: { line: line.id }, onclick: () => env.openLine(line.id) },
      footingTag(line.footing), h('b', line.text, h('small', sourceWords(record, line.source))), h('span.dc-rule-r', badge(threads), disagree(line)));
  };

  return h('div.dc-settled',
    h('header.dc-fhead',
      h('div.dc-count', h('b', String(scenarios.length + rules.length)), h('span', 'settled by convention')),
      h('p', 'Nobody has to decide these. Convention, the platform or the project already answers them. They are listed so you can disagree: disagreeing opens a comment on that line.')),
    scenarios.length ? h('section.dc-sset',
      h('h3', 'Scenarios by convention', h('em', `${plural(scenarios.length, 'scenario')}, ${long(total, unit)} in slice ${R.sliceNumber(record)}`)),
      h('p', 'Behavior to build that nobody has to choose. Each has a price and is built like a decided scenario.'),
      h('div.dc-convs', scenarios.map(card))) : null,
    rules.length ? h('section.dc-sset',
      h('h3', 'Plain rules', h('em', plural(rules.length, 'rule'))),
      h('div.rows', rules.map(rule))) : null,
    !scenarios.length && !rules.length ? h('p.dc-none', 'Nothing is settled by convention yet. The decisions stage lists what convention answers.') : null);
}

export function lineInspector(env, line) {
  const unit = env.settings().unit ?? 'days';
  const record = env.record();
  const threads = threadsOn(record, 'decision', line.id);
  const { given, cost } = line.then ? asShipped(record, line) : {};
  const priced = record.prices[line.id];
  const isEng = holds(env.seat(), ['engineering', 'lead']);
  return [
    h('div.sec', h('div.sec-k', h('span', line.then ? 'Scenario by convention' : 'Plain rule'), footingTag(line.footing)), h('h3', line.text),
      h('p', line.then ? `Built in slice ${R.sliceNumber(record)} without anyone choosing it. It never moves between slices.` : 'A rule the agents follow. It costs nothing on its own.')),
    line.then ? h('div.sec', { style: { '--d': 1 } }, h('h4', 'As a scenario'),
      h('pre.gkb', h('b', 'Given '), given, '\n', h('b', 'When  '), line.when, '\n', h('b', 'Then  '), line.then),
      line.screen ? h('p', `On the screen “${screenName(record, line.screen)}”.`) : null) : null,
    line.then && cost ? h('div.sec', { style: { '--d': 1 } }, h('h4', 'What it costs'),
      h('div.dc-bigcost', h('b', num(cost.n)), h('span', unit), range(cost, unit) ? h('small', range(cost, unit)) : null),
      priced ? null : h('p', cost.basis),
      h('p.dc-by', priced ? `Corrected by ${priced.by}, ${relTime(priced.at)}: ${priced.why}` : 'Estimated by the agent. Engineering corrects it if it is off.'),
      isEng ? h('button.btn.sm', { type: 'button', data: { k: 'dc-reprice-line' }, style: { marginTop: '8px' }, onclick: () => env.repriceLine(line, cost) }, 'Correct the price') : null) : null,
    h('div.sec', { style: { '--d': 2 } }, h('h4', 'Source'), h('p', sourceWords(record, line.source))),
    h('div.sec', { style: { '--d': 3 } }, h('h4', 'Comments'),
      threads.length ? h('div.dc-tl', threads.map((c) => h('button.dc-tli', { type: 'button', onclick: () => env.openThread(c.id) }, h('b', c.text), h('span', `${c.author}, ${stateWord(c).toLowerCase()}`)))) : h('p', 'None. Disagree to open one.'),
      h('button.btn.sm', { type: 'button', style: { marginTop: '10px' }, onclick: () => env.commentOn({ kind: 'decision', ref: line.id }, line.text, 'requirement') }, icon('plus'), 'Disagree')),
  ];
}
