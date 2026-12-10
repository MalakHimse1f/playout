// The workspace's tools in the top bar: the running total of the current slice, the team rules, and the log with Restore.
// On a narrow bar they fold into one menu.

import { holds } from '../../../core/seats.js';
import * as R from '/core/record.js';
import { formatMinutes, formatTokenRange, isAgentTime } from '/core/sizing.js';
import { api, fileBase } from '../api.js';
import { long, short } from '../decide/words.js';
import { SIGNOFF, REQUIRED_STATES } from '../settings/model.js';
import { stepper } from '../settings/parts.js';
import { canChangeAllowance } from '../settings/rules.js';
import { flagName, templateName } from '../steps/common.js';
import { bump, clear, h, icon, initials, menu, plural, relTime, seatName, toast } from '../ui.js';
import { isPoint, logWords } from './words.js';
import { STOP_AND_ASK } from '/core/stop-rules.js';

const num = (n) => String(Math.round(Number(n) * 100) / 100);

/**
 * mountTools({ state, actions, frame, flow }) → { elements, sync(), destroy() }. `elements` go at the start of
 * the bar's right side. `frame`: { projectId, drawer, current(), go(id), openDecision(id), preview() }.
 */
export function mountTools({ state, actions, frame, flow }) {
  const cleanups = [];
  const S = () => state.get();
  const seat = () => S().me?.seat ?? 'owner';
  let shown = null; // the drawer of ours that is open: { kind, body, paint }

  // ---------- the running total ----------
  const totalN = h('span.bud-n');
  const sure = h('i');
  const maybe = h('i.t');
  const meter = h('span.bud-m', { attrs: { 'aria-hidden': 'true' } }, maybe, sure);
  const sliceK = h('em'); // names the slice once sizes() knows it
  const total = h('button.bud.fb-total', { type: 'button', hidden: true, onclick: () => openTotal() }, totalN, meter, sliceK);

  // The current slice as it stands, and as it would with the option being looked at.
  function sizes() {
    const { view, project } = S();
    const t = view?.totals;
    if (!t || !view.has.research) return null;
    let at = t.slice1;
    let sizing = t.sizing ?? null;
    const pick = frame.preview();
    const rec = view.record;
    if (pick && rec.choices[pick.decision]?.option !== pick.option) {
      const thin = Object.fromEntries(Object.entries(rec.thin).filter(([id]) => id !== pick.decision));
      try {
        const next = R.totals({ ...rec, thin, choices: { ...rec.choices, [pick.decision]: { option: pick.option } } }, project?.settings ?? {});
        at = next.slice1;
        sizing = next.sizing ?? sizing;
      } catch { /* the option left the record */ }
    }
    const lim = t.allowance;
    const over = lim !== null && at > lim && !R.exceptionFor(rec, Math.round((at - lim) * 100) / 100);
    return { now: t.slice1, at, lim, unit: t.unit, over, sizing, n: R.sliceNumber(rec) };
  }

  function syncTotal() {
    const s = sizes();
    total.hidden = !s;
    if (!s) return;
    const agent = isAgentTime(s.unit);
    const tok = agent && s.sizing?.tokens ? formatTokenRange(s.sizing.tokens) : '';
    const text = agent
      ? (s.lim === null ? formatMinutes(s.at, { about: true }) : `${formatMinutes(s.at, { about: true })} / ${formatMinutes(s.lim)}`)
      : (s.lim === null ? short(s.at, s.unit) : `${num(s.at)} / ${short(s.lim, s.unit)}`);
    if (totalN.textContent !== text) {
      const had = totalN.textContent;
      totalN.textContent = text;
      if (had) bump(total);
    }
    sliceK.textContent = R.sliceWords(s.n);
    total.classList.toggle('over', s.over);
    meter.hidden = s.lim === null;
    if (s.lim) {
      sure.style.transform = `scaleX(${Math.min(Math.min(s.now, s.at) / s.lim, 1)})`;
      maybe.style.transform = `scaleX(${Math.min(Math.max(s.now, s.at) / s.lim, 1)})`;
    }
    total.title = agent
      ? (s.lim === null
        ? `Slice ${s.n} is ${formatMinutes(s.at, { about: true })}${tok ? ` (${tok})` : ''} of one agent’s time. No limit is set.`
        : `Slice ${s.n} is ${formatMinutes(s.at, { about: true })}${tok ? ` (${tok})` : ''} of ${formatMinutes(s.lim)}. The limit is set by engineering.`)
      : (s.lim === null ? `Slice ${s.n} is ${long(s.at, s.unit)}. No limit is set.`
        : `Slice ${s.n} is ${num(s.at)} of ${long(s.lim, s.unit)}. The limit is set by engineering.`);
  }

  // With everything decided the total leads to Scope, where it is worked; before that, to the rule it counts against.
  function openTotal() {
    const { view } = S();
    const done = view?.path.length && view.path.every((d) => view.record.choices[d.id]);
    if (done && frame.current() !== 'scope') frame.go('scope');
    else open('rules');
  }

  // ---------- the buttons ----------
  const button = (cls, title, name, label, onclick) => h(`button.btn.sm.fb-btn.${cls}`, { type: 'button', title, ariaLabel: title, ariaPressed: 'false', onclick }, icon(name), h('span.fb-label', label));
  const rulesBtn = button('fb-rules', 'Team rules', 'rules', 'Team rules', () => open('rules'));
  const logBtn = button('fb-log', 'Log', 'log', 'Log', () => open('log'));
  const more = h('button.icon-btn.fb-more', { type: 'button', title: 'Total, team rules, flow map and log', ariaLabel: 'More', attrs: { 'aria-haspopup': 'menu' } }, icon('dots'));
  more.addEventListener('click', () => {
    const s = sizes();
    menu(more, [
      s ? { label: 'Running total', hint: isAgentTime(s.unit) ? `Slice ${s.n}: ${formatMinutes(s.at, { about: true })}${s.sizing?.tokens ? ` (${formatTokenRange(s.sizing.tokens)})` : ''}${s.lim === null ? '' : ` of ${formatMinutes(s.lim)}`}${s.over ? ', over' : ''}` : `Slice ${s.n}: ${s.lim === null ? long(s.at, s.unit) : `${num(s.at)} of ${long(s.lim, s.unit)}${s.over ? ', over' : ''}`}`, icon: 'gauge', on: openTotal } : null,
      { label: 'Team rules', icon: 'rules', on: () => open('rules') },
      flow && !flow.button.disabled ? { label: 'Flow map', hint: 'Every path through this feature', icon: 'brand', on: () => flow.toggle() } : null,
      { label: 'Log', hint: 'Who did what, and Restore', icon: 'log', on: () => open('log') },
    ].filter(Boolean));
  });

  // ---------- the drawers ----------
  const isOpen = () => Boolean(shown && frame.drawer.isOpen && shown.body.isConnected);

  function open(kind) {
    if (isOpen() && shown.kind === kind) { frame.drawer.close(); return; }
    const body = h(`div.fb-${kind}-body`);
    const what = kind === 'rules'
      ? { title: 'Team rules', sub: 'Owned by engineering. Checked by the app on every slice.', foot: h('span', 'These are typed rules, worked out from the decisions themselves. None is left to a model to interpret.'), paint: paintRules }
      : { title: 'Log', sub: 'Every choice, cut and sign-off, with who made it. Restore brings back the choices and cuts from that point.', paint: paintLog };
    shown = { kind, body, paint: () => what.paint(body) };
    frame.drawer.open({ title: what.title, sub: what.sub, body, foot: what.foot });
    shown.paint();
    sync();
  }

  function repaint() {
    if (!isOpen()) return;
    const scroller = shown.body.closest('.dr-b');
    const top = scroller?.scrollTop ?? 0;
    const held = shown.body.contains(document.activeElement) ? document.activeElement.closest('[data-k]')?.dataset.k : null;
    shown.paint();
    if (scroller) scroller.scrollTop = top;
    if (held) shown.body.querySelector(`[data-k="${CSS.escape(held)}"]`)?.focus({ preventScroll: true });
  }

  // ---------- team rules ----------
  let saving = false;
  async function setRule(patch) {
    const { project } = S();
    if (!project || saving) return;
    saving = true;
    try {
      const settings = { ...project.settings, playbook: { ...project.settings.playbook, ...patch } };
      await api.writeProjectFile(project.id, 'playout.json', `${JSON.stringify(settings, null, 2)}\n`, fileBase(project, 'playout.json', 'rule'));
      await actions.openProject(project.id, { quiet: true });
    } catch (error) {
      toast(error.message, { quiet: true });
      // Refused because the settings changed: they are read again, so the newer ones show.
      if (error.status === 409) await actions.openProject(project.id, { quiet: true });
    } finally {
      saving = false;
      repaint();
    }
  }

  function paintRules(body) {
    const { project, me, view, feature } = S();
    if (!project) return;
    const settings = project.settings ?? {};
    const rules = settings.playbook ?? {};
    const engineer = holds(seat(), ['engineering', 'lead']);
    const can = Boolean(me?.owner && engineer);
    const unit = view?.totals?.unit ?? settings.unit ?? 'days';
    const limit = settings.allowance?.n ?? null;
    const chosen = view && Object.keys(view.record.choices).length;
    const t = view?.totals;
    const sw = (key, label, about, on, set) => h(`button.tr-tg${on ? '.on' : ''}`, { type: 'button', disabled: !can, data: { k: key }, attrs: { 'aria-pressed': String(on) }, onclick: () => set(!on) },
      h('span', label, about ? h('small', about) : null), h('i.tr-sw'));
    const sec = (title, ...children) => h('div.sec', h('h4', title), ...children);
    const lines = (...items) => h('ul.kv', items.map(([strong, rest]) => h('li', h('b', strong), rest ? ` ${rest}` : null)));
    const asked = rules.signoff ?? SIGNOFF.map((f) => f.id);
    const required = REQUIRED_STATES.filter((s) => (rules.required_states ?? []).includes(s.id)).map((s) => s.name.toLowerCase());
    const states = required.length > 1 ? `${required.slice(0, -1).join(', ')} and ${required.at(-1)}` : required[0];
    const stop = [...new Set([...STOP_AND_ASK, ...(rules.stop ?? [])])];

    clear(body,
      can ? null : h('div.banner', engineer ? 'Only the person running Playout changes these here. You can read them.' : `As ${seatName(seat())} you can read these. Only the engineering seat changes them.`),
      sec('Slice limit',
        h('div.tr-lim',
          h('b', limit === null ? 'None' : isAgentTime(unit) ? formatMinutes(limit) : num(limit)),
          h('span', isAgentTime(unit) ? 'of one agent’s time in one hand-off' : `engineering ${unit} in one hand-off`)),
        h('p', `${chosen && t
          ? (isAgentTime(unit)
            ? `${feature.record.title}, slice ${R.sliceNumber(feature.record)}, stands at ${formatMinutes(t.slice1, { about: true })}${t.sizing?.tokens ? ` (${formatTokenRange(t.sizing.tokens)})` : ''}${t.allowance === null ? '' : ` of ${formatMinutes(t.allowance)}`}.`
            : `${feature.record.title}, slice ${R.sliceNumber(feature.record)}, stands at ${num(t.slice1)}${t.allowance === null ? ` ${unit}` : ` of ${long(t.allowance, unit)}`}.`)
          : 'Estimated live while product decides.'} Going over is not refused: the app proposes what to ship first.`),
        canChangeAllowance(me) ? h('p', h('a.lk', { href: `/p/${encodeURIComponent(project.id)}/settings/allowance`, onclick: () => frame.drawer.close() }, 'Change the limit, with its basis')) : null),
      sec('Needs an engineer’s sign-off', h('div', SIGNOFF.map((f) => sw(`area-${f.id}`, flagName(f.id), f.what, asked.includes(f.id),
        (on) => setRule({ signoff: SIGNOFF.map((x) => x.id).filter((id) => (id === f.id ? on : asked.includes(id))) }))))),
      sec('Hand-off and work orders',
        sw('accept', 'An engineer accepts each slice', 'Nothing reaches a tracker or an agent before that', rules.acceptance !== false, (on) => setRule({ acceptance: on })),
        h('div.tr-lim.sm', can ? null : h('b', String(rules.inflight ?? 2)), h('span', 'work orders in flight per owner, so review keeps up'),
          can ? stepper('tr-flight', 'Work orders in flight', rules.inflight ?? 2, { min: 1, max: 9, disabled: saving }, (n) => setRule({ inflight: Math.round(n) })) : null),
        lines(['Same file, not together.', 'Two work orders that change one file run one after the other'], ['A person first', 'for sign-off areas and for changes to how a release goes out'])),
      sec('Changing a decision', lines(
        ['Anyone can comment', 'on any part of a mock, a card or a step'],
        ['A comment stays open', 'until product and engineering back the same outcome'],
        ['Nobody changes it alone.', 'Once a step is discussed, settled or handed off, a change goes in as a version'],
        ['Agents draft versions.', 'People back them'])),
      sec('Every slice must have', lines(
        ['Outcomes you can observe.', 'Each Then names something a user or a test can see'],
        states ? [`${states[0].toUpperCase()}${states.slice(1)} ${required.length === 1 ? 'state' : 'states'}.`, 'Decided, or covered by a named convention'] : ['No states are required.', 'The team asks for none by name'],
        ['Nothing left open.', 'No undecided step, no unsettled comment'])),
      sec('Spec format', lines([`${templateName(rules.template)}.`, rules.template && rules.template.startsWith('templates/') ? `From ${rules.template}` : 'Built in'])),
      sec('Coding agents stop and ask when', h('ul.kv', stop.map((text) => h('li', text)))));
  }

  // ---------- the log ----------
  async function restore(line) {
    const record = await actions.applyOp('restore', line.n);
    if (!record) return;
    frame.drawer.close();
    toast('Restored. Later entries stay in the log');
    const next = R.path(record).find((d) => !record.choices[d.id]);
    if (next) frame.openDecision(next.id);
    else frame.go('scope');
  }

  function paintLog(body) {
    const { feature, project } = S();
    const log = feature?.log ?? [];
    if (!log.length) { clear(body, h('p.pane-note.tr-empty', 'Nothing logged yet. The log starts with your first decision.')); return; }
    const record = feature.record;
    const latest = log.findLast(isPoint);
    const rows = log.map((line) => {
      let words;
      try { words = logWords(line, record, project?.settings ?? {}); } catch { words = line.op; }
      return h('li',
        h(`i.av${line.seat === 'product' ? '.f' : ''}`, { attrs: { 'aria-hidden': 'true' } }, initials(line.by)),
        h('div', words),
        h('span', `${line.by}, ${seatName(line.seat).toLowerCase()}${line.via === 'lead' ? ' (as lead)' : ''}, ${relTime(line.at)}`),
        isPoint(line) && line !== latest && line.n !== undefined ? h('button.lk', { type: 'button', data: { k: `restore-${line.n}` }, ariaLabel: `Restore: ${words}`, onclick: () => restore(line) }, 'Restore') : null);
    });
    clear(body, h('ul.tr-log', rows.reverse()));
  }

  // ---------- following the store ----------
  function sync() {
    syncTotal();
    for (const [btn, kind] of [[rulesBtn, 'rules'], [logBtn, 'log']]) {
      const on = isOpen() && shown.kind === kind;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    }
  }
  cleanups.push(state.select((s) => [s.view, s.project?.settings, s.me, s.feature?.log], () => { sync(); repaint(); }));

  return {
    elements: [total, rulesBtn, flow?.button, logBtn, more].filter(Boolean),
    sync,
    destroy() { cleanups.splice(0).forEach((fn) => fn()); },
  };
}
