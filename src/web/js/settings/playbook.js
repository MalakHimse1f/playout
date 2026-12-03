// The playbook (spec 8.5): how this team gets to a decision and how it is written down.
// What the product guarantees is locked, with the reason said.

import { h, icon, toast } from '../ui.js';
import { flagName, joinWords, templateName } from '../steps/common.js';
import { BUILTIN_TEMPLATES, FACT_KINDS, GUARANTEES, REQUIRED_STATES, SIGNOFF, STEPS } from './model.js';
import { chips, note, reflect, repaint, row, sectionBox, stepper, toggle } from './parts.js';

const lower = (list) => joinWords(list.map((x) => x.toLowerCase()));

export function playbookSection(ctx) {
  const { el, body } = sectionBox({ id: 'playbook', title: 'Playbook', file: 'playout.json', lead: 'The part of how you work that the app checks. Wording, tone and standards go in AGENTS.md.' });
  const draft = () => ctx.drafts().settings;
  const pb = () => draft().now.playbook ?? {};
  const set = (key, value) => draft().set(['playbook', key], value);

  const plain = h('p.pb-plain');
  const steps = h('ol.pb-steps');
  const facts = h('div');
  const states = h('div');
  const signoff = h('div.pb-sign');
  const templates = h('div.pb-tpls', { attrs: { role: 'radiogroup', 'aria-label': 'Spec template' } });
  const unknownTemplate = h('div.pb-unknown');
  const word = (key, standard) => {
    const input = h('input.in.pb-word', { maxLength: 30, attrs: { 'aria-label': `Your word for ${standard}`, placeholder: standard } });
    input.addEventListener('input', () => draft().set(['playbook', 'words', key], input.value.trim() || undefined));
    return input;
  };
  const wordSlice = word('slice', 'slice');
  const wordOrder = word('work order', 'work order');
  const wordSample = h('small');
  const accept = h('div');
  const inflight = h('div');
  const backers = h('div');
  const stop = h('div.pb-stop');
  const stopIn = h('input.in', { maxLength: 200, attrs: { 'aria-label': 'A new reason to stop and ask', placeholder: 'A date or week rule is unclear' } });
  const stopAdd = () => {
    const text = stopIn.value.trim();
    if (!text) return stopIn.focus();
    const list = pb().stop ?? [];
    if (!list.includes(text)) set('stop', [...list, text]);
    stopIn.value = '';
    stopIn.focus();
  };
  stopIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); stopAdd(); } });
  const stopRow = h('div.sx-inline', stopIn, h('button.btn.sm', { type: 'button', onclick: stopAdd }, 'Add'));

  body.append(
    plain,
    h('div.sx-sub', 'Steps, in order'),
    steps,
    row('Facts to find', 'What research has to settle before the first decision.', facts),
    row('Required states', 'Every screen decision says what happens in each.', states),
    row('Sign-off areas', 'A choice that touches one waits for a named engineer.', signoff),
    h('div.sx-sub', 'Spec template'),
    unknownTemplate,
    templates,
    row('Your words', 'Used in the spec and work orders instead of ours.', h('div.pb-words', h('label', h('span', 'slice'), wordSlice), h('label', h('span', 'work order'), wordOrder)), wordSample),
    row('Engineer accepts a hand-off', 'On: work orders are released only when a named engineer accepts the slice.', accept),
    row('Work orders in flight', 'The most the plan starts at once.', inflight),
    row('Who backs a version', 'A change to an agreed decision needs these seats.', backers),
    row('Stop and ask', 'Added to every agent brief, after the built-in reasons.', stop, stopRow));

  function move(id, by) {
    const list = [...(pb().steps ?? STEPS.map((s) => s.id))];
    const i = list.indexOf(id), j = i + by;
    if (i < 0 || j < 1 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    set('steps', list);
  }

  function flipStep(id, on) {
    const list = pb().steps ?? STEPS.map((s) => s.id);
    if (!on) return set('steps', list.filter((x) => x !== id));
    // Back where it usually sits: after the last step before it that is on.
    const usual = STEPS.map((s) => s.id);
    const before = usual.slice(0, usual.indexOf(id)).filter((x) => list.includes(x)).at(-1);
    const next = [...list];
    next.splice(before ? next.indexOf(before) + 1 : 0, 0, id);
    set('steps', next);
  }

  function paintSteps() {
    const on = pb().steps ?? STEPS.map((s) => s.id);
    const off = STEPS.filter((s) => !on.includes(s.id));
    const all = [...on.map((id) => STEPS.find((s) => s.id === id) ?? { id, name: id, what: 'A step this app does not know.' }), ...off];
    repaint(steps, all.map((s) => {
      const isOn = on.includes(s.id);
      const i = on.indexOf(s.id);
      return h(`li.pb-step${isOn ? '' : '.off'}`, { data: { step: s.id } },
        h('i.num', isOn ? String(i + 1) : '–'),
        h('div.pb-step-t', h('b', s.name), h('span', s.what, s.locked ? h('em', ` Stays on. ${s.locked}`) : null)),
        h('div.pb-step-a',
          isOn && s.id !== 'brief' ? [
            h('button.pb-mv.up', { type: 'button', data: { k: `up-${s.id}` }, disabled: i <= 1, attrs: { 'aria-label': `Move ${s.name} earlier` }, onclick: () => move(s.id, -1) }, icon('chev')),
            h('button.pb-mv', { type: 'button', data: { k: `down-${s.id}` }, disabled: i >= on.length - 1, attrs: { 'aria-label': `Move ${s.name} later` }, onclick: () => move(s.id, 1) }, icon('chev')),
          ] : null,
          s.locked ? h('i.tag', 'always') : toggle(`step-${s.id}`, s.name, isOn, (v) => flipStep(s.id, v))));
    }));
  }

  function paintPlain() {
    const p = pb();
    const on = (p.steps ?? STEPS.map((s) => s.id)).map((id) => STEPS.find((s) => s.id === id)?.name ?? id);
    const asked = FACT_KINDS.filter((f) => f.locked || (p.facts ?? []).includes(f.id)).map((f) => f.name);
    const required = REQUIRED_STATES.filter((s) => (p.required_states ?? []).includes(s.id)).map((s) => s.name);
    const signs = (p.signoff ?? []).map(flagName);
    const slice = p.words?.slice || 'slice';
    repaint(plain,
      h('span', `A feature goes ${on.join(', then ')}. `),
      h('span', `Research settles ${lower(asked)} first. `),
      h('span', required.length ? `Every screen says what it shows when ${lower(required.map((r) => ({ Empty: 'empty', Loading: 'loading', Error: 'something fails', Offline: 'offline' })[r]))}. ` : 'No state is required. '),
      h('span', signs.length ? `Engineering signs off ${lower(signs)}. ` : 'Nothing needs a sign-off. '),
      h('span', `The spec is written as ${templateName(p.template ?? 'gwt')}. `),
      h('span', p.acceptance === false ? `A handed-off ${slice} releases its work at once.` : `A handed-off ${slice} waits for an engineer to accept it.`));
  }

  function paintTemplates() {
    const current = pb().template ?? 'gwt';
    const ids = ctx.kits()?.templates?.length ? ctx.kits().templates : Object.keys(BUILTIN_TEMPLATES);
    const all = [...ids].sort((a, b) => Object.keys(BUILTIN_TEMPLATES).indexOf(a) - Object.keys(BUILTIN_TEMPLATES).indexOf(b));
    if (!all.includes(current)) all.push(current);
    repaint(templates, all.map((id) => {
      const t = BUILTIN_TEMPLATES[id] ?? { name: id, sample: 'A template of your own, from .playout/.' };
      return h(`button.pb-tpl${id === current ? '.on' : ''}`, { type: 'button', data: { k: `tpl-${id}` }, attrs: { role: 'radio', 'aria-checked': String(id === current) }, onclick: () => set('template', id) },
        h('b', t.name), h('pre', t.sample));
    }));
  }

  function sync() {
    const p = pb();
    const dis = ctx.readOnly();
    paintPlain();
    paintSteps();
    repaint(facts, chips('fact', FACT_KINDS.map((f) => ({ id: f.id, name: f.name, title: f.what, on: f.locked || (p.facts ?? []).includes(f.id), locked: f.locked })),
      (id, on) => set('facts', FACT_KINDS.map((f) => f.id).filter((x) => (x === id ? on : (pb().facts ?? []).includes(x))))));
    repaint(states, chips('state', REQUIRED_STATES.map((s) => ({ id: s.id, name: s.name, title: s.what, on: (p.required_states ?? []).includes(s.id) })),
      (id, on) => set('required_states', REQUIRED_STATES.map((s) => s.id).filter((x) => (x === id ? on : (pb().required_states ?? []).includes(x))))));
    repaint(signoff, SIGNOFF.map((s) => {
      const on = (p.signoff ?? []).includes(s.id);
      return h(`button.pb-flag${on ? '.on' : ''}`, { type: 'button', data: { k: `sign-${s.id}` }, attrs: { 'aria-pressed': String(on) }, onclick: () => set('signoff', SIGNOFF.map((f) => f.id).filter((x) => (x === s.id ? !on : (pb().signoff ?? []).includes(x)))) },
        h('i.box'), h('b', s.name), h('span', s.what));
    }));
    paintTemplates();
    const known = ctx.kits()?.templates?.length ? ctx.kits().templates : Object.keys(BUILTIN_TEMPLATES);
    const current = p.template ?? 'gwt';
    repaint(unknownTemplate, known.includes(current) ? null : h('p.su-refused', { attrs: { role: 'alert' } }, h('b', `There is no spec template called “${current}”. `), 'Writing the spec fails until you pick one below.'));
    reflect(wordSlice, p.words?.slice ?? '');
    reflect(wordOrder, p.words?.['work order'] ?? '');
    wordSlice.readOnly = wordOrder.readOnly = dis;
    wordSample.textContent = `Reads as: “${(p.words?.slice || 'slice').replace(/^./, (c) => c.toUpperCase())} 1 of 2”, “Build this one ${p.words?.['work order'] || 'work order'}”.`;
    repaint(accept, toggle('accept', 'Engineer accepts a hand-off', p.acceptance !== false, (v) => set('acceptance', v)));
    repaint(inflight, stepper('flight', 'Work orders in flight', p.inflight ?? 2, { min: 1, max: 9, disabled: dis }, (n) => set('inflight', Math.round(n))));
    const who = p.backers ?? ['product', 'engineering'];
    repaint(backers,
      h('div.chips', who.map((s) => h('span.chip.on.lock', s.replace(/^./, (c) => c.toUpperCase())))),
      h('button.lk.pb-why', { type: 'button', data: { k: 'why-backers' }, onclick: () => toast(`“${GUARANTEES[4]}” Playout has two backing seats today, so both stay.`, { quiet: true, ms: 5200 }) }, 'Why this is fixed'));
    const list = p.stop ?? [];
    repaint(stop, list.length
      ? h('ul.pb-stops', list.map((text, i) => h('li', h('span', text), dis ? null : h('button.pb-x', { type: 'button', data: { k: `stop-${i}` }, attrs: { 'aria-label': `Remove: ${text}` }, onclick: () => set('stop', list.filter((_, k) => k !== i)) }, icon('x')))))
      : h('span.sx-quiet', 'Only the built-in reasons so far.'));
    stopRow.hidden = dis;
  }

  return { id: 'playbook', el, body, sync, footer: () => note('Research and Decide cannot be switched off: the guarantees depend on them.') };
}
