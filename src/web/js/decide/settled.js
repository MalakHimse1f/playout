// Settled by convention: the lines nobody has to decide. Scenarios by convention carry Given, When, Then,
// a cost and a source; plain rules carry a sentence and a source. Each is listed so the person can disagree.

import * as R from '/core/record.js';
import { footingTag, h, icon, plural } from '../ui.js';
import { long, short } from './words.js';
import { badge, threadsOn } from './threads.js';

export function settledLines(record) {
  const all = record.stage.decisions?.settled ?? [];
  return { scenarios: all.filter((l) => l.then), rules: all.filter((l) => !l.then), all };
}

export function settledCanvas(env) {
  const record = env.record();
  const unit = env.settings().unit ?? 'days';
  const { scenarios, rules } = settledLines(record);
  const total = env.view().totals?.settled ?? 0;
  const given = (line) => { try { return R.scenarios(record, 1).find((s) => s.id === line.id)?.given ?? line.given; } catch { return line.given; } };

  const disagree = (line) => h('button.btn.sm.quiet', { type: 'button', onclick: (e) => { e.stopPropagation(); env.commentOn({ kind: 'decision', ref: line.id }, line.text, 'requirement'); } }, 'Disagree');
  const card = (line, i) => {
    const threads = threadsOn(record, 'decision', line.id);
    return h(`article.card.soft.dc-conv${env.ui.line === line.id ? '.on' : ''}`, { style: { '--i': i }, onclick: () => env.openLine(line.id), tabIndex: 0, data: { line: line.id } },
      h('div.dc-conv-h', footingTag(line.footing), h('b', line.text), badge(threads), line.cost ? h('span.dc-cost', short(line.cost.n, unit)) : null),
      h('pre.gkb.dc-gwt', h('b', 'Given '), given(line), '\n', h('b', 'When  '), line.when, '\n', h('b', 'Then  '), line.then),
      h('div.dc-conv-f', h('span.card-m', `Source: ${line.source}`), disagree(line)));
  };
  const rule = (line) => {
    const threads = threadsOn(record, 'decision', line.id);
    return h(`div.rw.dc-rule${env.ui.line === line.id ? '.on' : ''}`, { data: { line: line.id }, onclick: () => env.openLine(line.id) },
      footingTag(line.footing), h('b', line.text, h('small', line.source)), h('span.dc-rule-r', badge(threads), disagree(line)));
  };

  return h('div.dc-settled',
    h('header.dc-fhead',
      h('div.dc-count', h('b', String(scenarios.length + rules.length)), h('span', 'settled by convention')),
      h('p', 'Nobody has to decide these. Convention, the platform or the project already answers them. They are listed so you can disagree: disagreeing opens a comment on that line.')),
    scenarios.length ? h('section.dc-sset',
      h('h3', 'Scenarios by convention', h('em', `${plural(scenarios.length, 'scenario')}, ${long(total, unit)} in slice 1`)),
      h('p', 'Behavior to build that nobody has to choose. Drawn, priced and built like a decided scenario.'),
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
  return [
    h('div.sec', h('div.sec-k', h('span', line.then ? 'Scenario by convention' : 'Plain rule'), footingTag(line.footing)), h('h3', line.text),
      h('p', line.then ? 'Built in slice 1 without anyone choosing it. It never moves between slices.' : 'A rule the agents follow. It costs nothing on its own.')),
    line.then ? h('div.sec', { style: { '--d': 1 } }, h('h4', 'As a scenario'),
      h('pre.gkb', h('b', 'Given '), line.given, '\n', h('b', 'When  '), line.when, '\n', h('b', 'Then  '), line.then),
      line.cost ? h('p', `${long(line.cost.n, unit)}${line.cost.lo !== line.cost.hi ? ` (${line.cost.lo} to ${long(line.cost.hi, unit)})` : ''}. ${line.cost.basis ?? ''}`) : null,
      line.screen ? h('p', `On the screen “${line.screen}”.`) : null) : null,
    h('div.sec', { style: { '--d': 2 } }, h('h4', 'Source'), h('p', line.source)),
    h('div.sec', { style: { '--d': 3 } }, h('h4', 'Comments'),
      threads.length ? h('div.dc-tl', threads.map((c) => h('button.dc-tli', { type: 'button', onclick: () => env.openThread(c.id) }, h('b', c.text), h('span', `${c.author}, ${c.state}`)))) : h('p', 'None. Disagree to open one.'),
      h('button.btn.sm', { type: 'button', style: { marginTop: '10px' }, onclick: () => env.commentOn({ kind: 'decision', ref: line.id }, line.text, 'requirement') }, icon('plus'), 'Disagree')),
  ];
}
