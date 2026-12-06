// The backlog page: the slice as the parent item, the running or last build, the plan strip, one row per
// work order in groups, then what needs no build work and slice 2. A page, not a canvas.

import { sliceNumber } from '/core/record.js';
import { agentWords, harnessMark, modelName } from '../assist/agent.js';
import { providerName } from '../steps/common.js';
import { clear, clock, enter, flip, h, icon, menu, plural, spinner, toast } from '../ui.js';
import { GROUPINGS, STATES, VIEWS, amount, groupsOf, itemGroups, num, unitShort, unitWord, viewById, viewCount, viewLabel, whyNotBuild } from './model.js';
import { checkWords, cleanupSteps, cleanupWords, uncoveredWords } from './progress.js';
import { kbd } from './commands.js';
import { outsideWords, rowCopy } from './handoff.js';

/** The agent on a work order, as a small chip: its mark and its model, the rest in the tooltip. */
export function agentChip(agent, providers, { live = false } = {}) {
  if (!agent?.provider) return null;
  const p = providers?.find((x) => x.id === agent.provider);
  const name = agent.model ? modelName(p, agent.model) : providerName(p ?? { id: agent.provider });
  return h(`span.bl-agent${live ? '.live' : ''}`, { title: `${agentWords(agent, providers)}${agent.use ? `, for ${agent.use}` : ''}` },
    harnessMark(agent.provider), h('span', name), live ? h('i.bl-agent-dot', { attrs: { 'aria-hidden': 'true' } }) : null);
}

/** The round mark of a state, drawn in CSS from data-s. */
export const glyph = (state) => h('i.bl-g', { data: { s: state }, title: STATES[state]?.name ?? state, attrs: { 'aria-label': STATES[state]?.name ?? state, role: 'img' } });

/** A work order's short key as a small button that opens it. */
export const keyChip = (item, onOpen) => h('button.bl-k', {
  type: 'button', title: `${item.key} ${item.order.title}: ${STATES[item.state].name.toLowerCase()}`,
  onclick: (e) => { e.stopPropagation(); onOpen(item.id); },
}, item.key);

/** The view menu, for the widths where the left pane is a drawer. */
export function viewButton(model, current, onView, label) {
  const btn = h('button.btn.sm.bl-viewbtn', { type: 'button', attrs: { 'aria-label': 'Choose a view', 'aria-haspopup': 'menu' } }, label ?? (viewById(current).page ? 'Views' : viewLabel(viewById(current), model?.n)), icon('chev'));
  btn.addEventListener('click', () => {
    const items = [];
    let group = null;
    for (const v of VIEWS) {
      if (group && v.group !== group) items.push('sep');
      group = v.group;
      const n = viewCount(model, v.id);
      items.push({ label: n == null ? viewLabel(v, model?.n) : `${viewLabel(v, model?.n)} (${n})`, checked: v.id === current, on: () => onView(v.id) });
    }
    menu(btn, items, { align: 'start' });
  });
  return btn;
}

export function backlogList({ onOpen, onPick, onGroup, onView, onClearPick, onBuildPicked, onCopy }) {
  const top = h('header.bl-top');
  const banner = h('div.bl-banner-host');
  const bar = h('div.bl-bar-h');
  const cols = h('div.bl-cols', { attrs: { 'aria-hidden': 'true' } });
  const groups = h('div.bl-groups', { attrs: { role: 'list' } });
  const picks = h('div.bl-picks', { hidden: true, attrs: { role: 'region', 'aria-label': 'Selected work orders' } });
  const listSec = h('section.bl-list', { attrs: { 'aria-label': 'Work orders' } }, bar, cols, groups);

  const rowOf = new Map();   // key → row element, kept so that rows can glide and keep focus
  const drawn = new WeakMap();   // element → the markup it last got, so an unchanged one is left alone
  let first = true;
  let lastShape = '';

  /** Refills an element only when what it shows has changed: nothing replays its entrance for nothing. */
  function refill(el, nodes) {
    const list = nodes.flat(Infinity).filter(Boolean);
    const probe = list.map((n) => n.outerHTML ?? n).join('');
    if (drawn.get(el) === probe) return;
    drawn.set(el, probe);
    clear(el, list);
  }

  function paintTop(model, ctx) {
    const { record, settings } = ctx;
    const n = sliceNumber(record);
    const more = model.moreSaves > 0
      ? h('b', `${model.inflight + 1} in flight would finish ${amount(settings, model.moreSaves)} sooner.`)
      : h('b', 'More in flight would not finish sooner.');
    const stat = (n, label) => h('div.bl-num', h('b', n), h('span', label));
    refill(top, [
      h('div.bl-title',
        h('span.bl-chip', model.key),
        h('h1', record.title),
        h('span.bl-of', `${settings.playbook?.words?.slice ?? 'slice'} ${n} of ${model.slice2.length ? n + 1 : n}`),
        h('span.bl-state', { data: { s: ctx.live?.kind === 'build' ? 'building' : model.slice.id } }, h('i'), ctx.live?.kind === 'build' ? 'Building' : model.slice.label)),
      h('div.bl-nums',
        stat(String(model.items.length), model.items.length === 1 ? 'work order' : 'work orders'),
        stat(num(model.sum), `${unitWord(settings, model.sum)} of work`),
        stat(num(model.days), `${unitWord(settings, model.days)} end to end, ${model.inflight} in flight`),
        h('p.bl-aside',
          model.inflight > 1 && model.saved > 0 ? `${amount(settings, model.sum)} one after another. ` : 'One work order at a time. ',
          more))]);
  }

  function rowParts(item, model, ctx) {
    const u = unitShort(ctx.settings);
    const tags = [];
    if (ctx.preview?.get(item.id)) tags.push(h(`span.tag.bl-pre`, { data: { p: ctx.preview.get(item.id) } }, ctx.preview.get(item.id) === 'merged' ? 'merged' : 'in flight'));
    const working = ctx.live?.kind === 'build' && item.state === 'inflight';
    if (working && ctx.live.stopping) tags.push(h('span.tag.bl-warn-tag', 'cleaning up'));
    else if (working) tags.push(agentChip(ctx.live.agents?.get(item.id), ctx.providers, { live: true }) ?? h('span.tag.ink', spinner(), 'in flight'));
    else if (item.state === 'inflight') tags.push(h('span.tag.ink', spinner(), 'in flight'));
    const comesFirst = ctx.pickedSet?.added.some((x) => x.id === item.id);
    if (comesFirst) tags.push(h('span.tag.bl-warn-tag', { title: 'Selected because a work order you picked waits for it' }, 'comes first'));
    if (item.state === 'queued') tags.push(h('span.tag', 'in this build'));
    if (item.state === 'failed') tags.push(h('span.tag.ink', 'stopped'));
    if (item.state === 'question') tags.push(h('span.tag.bl-q', 'question'));
    if (item.state === 'held') tags.push(h('span.tag.ink', 'held'));
    if (item.state === 'missed') tags.push(h('span.tag.bl-warn-tag', { title: 'Built, but the review found the scenario is not met' }, 'missed'));
    if (item.state === 'unknown') tags.push(h('span.tag.bl-warn-tag', { title: 'The review could not say whether the scenario is met' }, 'look at it'));
    if (item.verdict === 'accepted') tags.push(h('span.tag', { title: 'A person accepted it as it is' }, 'accepted'));
    if (item.comments.length) tags.push(h('span.tag.ink', { title: item.comments.map((c) => `${c.author}: ${c.text}`).join('\n') }, item.comments.length > 1 ? `${item.comments.length} open comments` : 'open comment'));
    if (item.person) tags.push(h('span.tag.ink', { title: item.personBecause }, 'person first'));
    else if (!comesFirst && !working && item.state !== 'queued') tags.push(h('span.tag', 'agent-ready'));
    if (item.order.kind === 'enabling') tags.push(h('span.tag', { title: 'A foundation several scenarios need' }, 'enabling'));
    if (item.scenario?.standIn) tags.push(h('span.tag', { title: 'Ships a thinner option for now' }, 'stand-in'));

    let under;
    if (item.state === 'question') under = h('span.bl-under.bl-asks', item.question || 'An open question.');
    else if (item.state === 'held' && item.askedUpstream.length) under = h('span.bl-under', `Held behind the question on ${item.askedUpstream.map((id) => model.byId.get(id).key).join(', ')}`);
    else if (outsideWords(ctx.record, item)) under = h('span.bl-under', outsideWords(ctx.record, item));
    else if (item.gone) under = h('span.bl-under', `Its scenario is no longer in slice ${sliceNumber(ctx.record)}`);
    else if (!item.scenario) under = h('span.bl-under', 'Enabling work, no scenario of its own');
    else if (item.scenario.kind === 'settled') under = h('span.bl-under', { title: item.scenario.title }, `By convention: ${item.scenario.title}`);
    else under = h('span.bl-under', { title: `${item.scenario.title}: ${item.choice}` }, `${item.scenario.title} · ${item.choice ?? ''}`);

    const blockers = item.stored === 'done' ? [] : item.openBlockers;
    const shown = blockers.slice(0, blockers.length > 3 ? 2 : 3);
    const waitTitle = blockers.map((b) => `${model.byId.get(b.id).key}: ${b.file ? `both change ${b.file}` : 'must be done first'}`).join('\n');
    const pickable = !ctx.live && ctx.canBuild && !whyNotBuild(model, item);
    const added = ctx.pickedSet?.added.some((x) => x.id === item.id);
    const checked = ctx.picked.has(item.id) || added;
    return [
      h('button.bl-ck', {
        type: 'button', disabled: !pickable, tabIndex: -1,
        attrs: { 'aria-label': added ? `${item.key} comes first: unselect it and what waits for it` : `Select ${item.key} for a build`, 'aria-pressed': String(checked) },
        title: !pickable ? '' : added ? 'Comes first, because a work order you picked waits for it' : 'Select for a build (X)',
        onclick: (e) => { e.stopPropagation(); onPick(item.id); },
      }, h(`i.box${checked ? '.on' : ''}${added ? '.warn' : ''}`)),
      glyph(item.state),
      h('span.bl-id', { title: item.id }, item.key),
      h('span.bl-t', h('b', { title: item.order.title }, item.order.title), under),
      h('span.bl-tags', tags),
      h('span.bl-by', { title: waitTitle }, blockers.length
        ? [shown.map((b) => keyChip(model.byId.get(b.id), onOpen)), blockers.length > shown.length ? h('span.bl-more', `+${blockers.length - shown.length}`) : null]
        : h('span.dimmer', 'nothing')),
      h('span.bl-est', `${num(item.order.est)} ${u}`),
      h(`span.bl-own${item.person ? '.p' : ''}`, { title: item.person ? `A person first: ${item.personBecause}` : 'A coding agent can take it' }, icon(item.person ? 'seat' : 'agent')),
      h('span.bl-days', { title: `Day ${num(item.start)} to day ${num(item.end)} of the plan, wave ${item.wave}` }, `${num(item.start)}–${num(item.end)}`),
      rowCopy(item.key, () => onCopy({ order: item.id }, item.key)),
    ];
  }

  function row(key, cls, data, onclick) {
    let el = rowOf.get(key);
    if (!el) {
      el = h(`div.bl-r${cls}`, { tabIndex: 0, data: { row: key, ...data }, attrs: { role: 'listitem' } });
      el.addEventListener('keydown', (e) => {
        if (e.target !== el) return;
        if (e.key === 'Enter' && !(e.ctrlKey || e.metaKey)) { e.preventDefault(); el.click(); }
      });
      rowOf.set(key, el);
    }
    el.onclick = onclick;
    return el;
  }

  function groupHead(id, title, note, n, state) {
    return h('div.bl-gh', { data: { group: id } }, state ? glyph(state) : null, h('b', title), h('span', note), h('em', String(n)));
  }

  function extraRows(model, ctx, viewId) {
    const u = unitShort(ctx.settings);
    const out = [];
    if (viewId === 'all') {
      out.push(groupHead('none', 'No build work', 'checked at release', model.without.length));
      if (!model.without.length) out.push(h('p.bl-none', `Every scenario in slice ${sliceNumber(ctx.record)} has a work order.`));
      for (const s of model.without) {
        const el = row(`none:${s.id}`, '.bl-r-x', { scenario: s.id }, () => onOpen(`none:${s.id}`));
        el.classList.toggle('on', ctx.selected === `none:${s.id}`);
        refill(el, [h('span'), glyph('waiting'), h('span.bl-id', 'check'), h('span.bl-t', h('b', s.title), h('span.bl-under', s.then)),
          h('span.bl-tags', h('span.tag', 'at release')), h('span.bl-by'), h('span.bl-est', `${num(s.cost?.n ?? 0)} ${u}`), h('span'), h('span.bl-days'),
          rowCopy('this scenario', () => onCopy({ scenario: s.id }, 'the scenario'))]);
        out.push(el);
      }
    }
    // With backlog items written, what waits for the next slice is in its own item's group (PL-528): not listed twice.
    if ((viewId === 'all' && !ctx.written?.length) || viewId === 'slice2') {
      out.push(groupHead('slice2', `Slice ${sliceNumber(ctx.record) + 1}`, `decided, waits until slice ${sliceNumber(ctx.record)} ships`, model.slice2.length));
      if (!model.slice2.length) out.push(h('p.bl-none', 'Nothing waits for a later slice.'));
      for (const s of model.slice2) {
        const el = row(`s2:${s.id}`, '.bl-r-x', { scenario: s.id }, () => onOpen(`s2:${s.id}`));
        el.classList.toggle('on', ctx.selected === `s2:${s.id}`);
        refill(el, [h('span'), glyph('held'), h('span.bl-id', 'S2'), h('span.bl-t', h('b', s.title), h('span.bl-under', s.choice ?? s.then)),
          h('span.bl-tags', h('span.tag', 'already decided')), h('span.bl-by', h('span.dimmer', `slice ${sliceNumber(ctx.record)}`)), h('span.bl-est', `${num(s.cost?.n ?? 0)} ${u}`), h('span'), h('span.bl-days', 'later'),
          rowCopy('this scenario', () => onCopy({ scenario: s.id, later: true }, 'the scenario'))]);
        out.push(el);
      }
    }
    return out;
  }

  const EMPTY = {
    ready: ['Nothing is ready now', 'Every open work order waits for something, or all are done.'],
    waiting: ['Nothing is waiting', 'No work order is blocked by another.'],
    person: ['Nothing needs a person first', 'The plan marks every work order as fit for an agent.'],
    agent: ['Nothing is agent-ready', 'The plan gives every work order to a person.'],
    questions: ['No open questions', 'When an agent cannot build an order from the spec, its question appears here and holds what waits for it.'],
  };

  function paintList(model, ctx) {
    const viewId = ctx.viewId;
    const view = viewById(viewId);
    const items = viewId === 'slice2' ? [] : model.items.filter(view.test);
    // PL-528: once the feature wrote its backlog items, its orders show inside them: the one list, grouped by item.
    const byItem = ctx.written?.length > 0;
    const grouped = viewId === 'slice2' ? [] : byItem ? itemGroups(model, viewId, ctx.written) : groupsOf(model, viewId, ctx.group);
    const asked = viewId === 'questions' ? model.planQuestions : [];
    const notesOnly = asked.length > 0 && !items.length;

    clear(bar,
      viewButton(model, viewId, onView),
      h('h2', h('span', view.label), h('em', String(viewId === 'slice2' ? model.slice2.length : items.length + asked.length))),
      viewId === 'slice2' || notesOnly || byItem ? null : h('div.bl-group', h('span', 'Group by'),
        h('div.seg', { attrs: { role: 'group', 'aria-label': 'Group by' } }, GROUPINGS.map((g) => h(`button${ctx.group === g.id ? '.on' : ''}`, {
          type: 'button', attrs: { 'aria-pressed': String(ctx.group === g.id) }, onclick: () => onGroup(g.id),
        }, g.label)))));
    clear(cols, h('span'), h('span'), h('span', 'ID'), h('span', 'Work order'), h('span.bl-tags', 'Labels'), h('span.bl-by', 'Blocked by'), h('span.bl-est', 'Est.'), h('span.bl-own'), h('span.bl-days', 'Days'), h('span.bl-copy-h'));

    cols.hidden = notesOnly;

    const next = [];
    if (viewId !== 'slice2' && !items.length && !asked.length) {
      const [title, text] = EMPTY[viewId] ?? ['Nothing here', ''];
      next.push(h('div.bl-empty', h('h3', title), h('p', text), h('button.btn.sm', { type: 'button', onclick: () => onView('all') }, 'Show all work')));
    }
    for (const g of grouped) {
      next.push(groupHead(g.id, g.title, g.note, g.items.length, g.state));
      if (!g.items.length && g.empty) next.push(h('p.bl-none', { data: { group: `${g.id}-none` } }, g.empty));
      for (const item of g.items) {
        const el = row(item.id, '', { id: item.id }, () => onOpen(item.id));
        el.dataset.state = item.state;
        el.classList.toggle('on', ctx.selected === item.id);
        el.classList.toggle('picked', ctx.picked.has(item.id));
        const added = ctx.pickedSet?.added.findIndex((x) => x.id === item.id) ?? -1;
        const wasAdded = el.classList.contains('added');
        el.classList.toggle('added', added >= 0);
        if (added >= 0 && !wasAdded) {
          // Each order that has to come first lights up in turn, from the first of the plan down.
          el.style.setProperty('--k', String(added));
          el.classList.remove('arrive');
          void el.offsetWidth;
          el.classList.add('arrive');
        } else if (added < 0) el.classList.remove('arrive');
        el.setAttribute('aria-label', `${item.key} ${item.order.title}, ${STATES[item.state].name.toLowerCase()}`);
        refill(el, rowParts(item, model, ctx));
        next.push(el);
      }
    }
    if (asked.length) {
      next.push(groupHead('plan-questions', 'From the plan', '', asked.length),
        h('p.bl-none', 'A comment or a decision answers these, not a work order.'),
        ...asked.map((text) => h('p.bl-planq', { attrs: { role: 'listitem' } }, text)));
    }
    next.push(...extraRows(model, ctx, viewId));
    groups.classList.toggle('picking', ctx.picked.size > 0);

    const shape = next.map((el) => el.dataset?.row ?? el.dataset?.group ?? el.className).join('|');
    const focused = document.activeElement?.closest?.('.bl-r')?.dataset.row;
    const hadFocus = groups.contains(document.activeElement);
    if (shape === lastShape) {
      // the same rows in the same places: only the headings and notes are new
      [...groups.children].forEach((old, i) => { if (old !== next[i]) old.replaceWith(next[i]); });
    } else {
      const moving = [...groups.querySelectorAll('.bl-r')].filter((el) => next.includes(el));
      const here = new Set(groups.children);
      flip(moving, () => groups.replaceChildren(...next));
      if (!first) next.filter((el) => el.classList.contains('bl-r') && !here.has(el)).slice(0, 14).forEach((el, i) => enter(el, { i, y: 6, blur: 5 }));
      else next.slice(0, 22).forEach((el, i) => enter(el, { i, y: 8, blur: 6 }));
      lastShape = shape;
    }
    if (hadFocus && focused) rowOf.get(focused)?.focus({ preventScroll: true });
    first = false;
  }

  // ---------- the running or last job, above the plan ----------
  let bannerKey = '';

  /** Who is working on what right now: one lane per agent, its model and its work order. */
  function lanes(model, live, providers) {
    const working = [...live.orders].filter(([, state]) => state === 'inflight').map(([id]) => model.byId.get(id)).filter(Boolean);
    if (!working.length) return null;
    // one agent call holding several work orders is one lane
    if (live.calls === 1 && working.length > 1) {
      return h('div.bl-lanes', { attrs: { role: 'list', 'aria-label': 'Agents at work' } }, h('div.bl-lane', { attrs: { role: 'listitem' } },
        agentChip(live.agents?.get(working[0].id), providers, { live: true }) ?? h('span.bl-agent.live', icon('agent'), h('span', 'Agent'), h('i.bl-agent-dot')),
        h('span.bl-lane-arrow', { attrs: { 'aria-hidden': 'true' } }),
        h('b', working.map((item) => item.key).join(', ')), h('span', `${working.length} work orders in one call`)));
    }
    return h('div.bl-lanes', { attrs: { role: 'list', 'aria-label': 'Agents at work' } }, working.map((item, i) => h('div.bl-lane', { attrs: { role: 'listitem' }, style: { '--i': i } },
      agentChip(live.agents?.get(item.id), providers, { live: true }) ?? h('span.bl-agent.live', icon('agent'), h('span', 'Agent'), h('i.bl-agent-dot')),
      h('span.bl-lane-arrow', { attrs: { 'aria-hidden': 'true' } }),
      h('b', item.key), h('span', { title: item.order.title }, item.order.title))));
  }

  /** The clean-up after a stop, as steps that tick off one after another. */
  function cleanupList(live, { ended = false, result } = {}) {
    const git = result ? result.cleanup?.git !== false : live?.save?.start?.git !== false;
    const steps = cleanupSteps(live?.save, { git, ended });
    return h('ol.bl-clean', steps.map((step, i) => h(`li.${step.state}`, { style: { '--i': i } },
      h('i.bl-clean-m', { attrs: { 'aria-hidden': 'true' } }, step.state === 'done' ? icon('ok') : null),
      h('div', h('b', step.name), h('span', step.id === 'save' && live?.save?.branch ? `On the branch ${live.save.branch}` : step.hint)))));
  }

  function paintBanner(model, ctx) {
    const { live, last } = ctx;
    if (live) {
      const build = live.kind === 'build';
      if (build && live.stopping) {
        const key = `stop|${live.id}|${live.save?.phase}|${live.save?.branch ?? ''}`;
        if (key !== bannerKey) {
          const fresh = !bannerKey.startsWith(`stop|${live.id}|`);
          bannerKey = key;
          const el = h('div.bl-banner.run.bl-cleaning', { attrs: { role: 'status', 'aria-live': 'polite' } },
            h('div.bl-banner-top',
              h('i.job-dot'),
              h('div.bl-banner-t', h('b', 'Cleaning up'), h('span', 'The build was stopped. Nothing is lost: unfinished work is saved before any file is put back.'), h('code.bl-line')),
              h('span.bl-clock'),
              h('button.btn.sm', { type: 'button', disabled: true }, 'Stopping')),
            cleanupList(live),
            h('div.meter.run', h('i')));
          banner.replaceChildren(el);
          if (fresh) enter(el, { y: -6 });
        }
        tick(live);
        return;
      }
      const working = [...live.orders].filter(([, s]) => s === 'inflight').length;
      const agentsNow = Math.min(working, live.calls ?? working);
      const facts = build
        ? [live.doing === 'lead' ? 'The lead is choosing who builds what' : agentsNow ? `${plural(agentsNow, 'agent')} working${live.atOnce ? `, up to ${live.atOnce} at once` : ''}` : 'Starting',
          live.batches ? `step ${live.batch || live.batches} of ${live.batches}` : null, live.total ? `${live.finished} of ${live.total} finished` : null,
          live.save?.commits?.length ? `${plural(live.save.commits.length, 'commit')} so far` : null]
        : [live.checks.length ? live.checks.map((c) => `${c.folder ? `${c.folder} ` : ''}${c.name} ${c.state.replace('_', ' ')}`).join(', ') : live.doing ? null : 'Starting', { compare: 'comparing with the wireframes', reviewer: 'a reviewing agent is reading', fix: 'one build call is fixing the findings' }[live.doing]];
      const who = build ? [...live.orders].filter(([, s]) => s === 'inflight').map(([id]) => `${id}:${JSON.stringify(live.agents?.get(id) ?? null)}`).join() : '';
      const key = `live|${live.id}|${facts.join()}|${who}`;
      if (key !== bannerKey) {
        const fresh = !bannerKey.startsWith(`live|${live.id}|`);
        bannerKey = key;
        const el = h('div.bl-banner.run', { attrs: { role: 'status' } },
          h('div.bl-banner-top',
            h('i.job-dot'),
            h('div.bl-banner-t',
              h('b', build ? 'Building' : 'Reviewing'),
              h('span', facts.filter(Boolean).join(' · ')),
              h('code.bl-line')),
            h('span.bl-clock'),
            ctx.canBuild ? h('button.btn.sm', { type: 'button', onclick: ctx.onStop, title: 'Agents end, unfinished work is saved on a branch, and files go back to the last commit' }, icon('stop'), 'Stop') : null),
          build ? lanes(model, live, ctx.providers) : null,
          h(`div.meter${build && live.total ? '' : '.run'}`, h('i', { style: { '--v': build && live.total ? Math.max(0.02, live.finished / live.total) : 0 } })));
        banner.replaceChildren(el);
        if (fresh) enter(el, { y: -6 });
      }
      tick(live);
      return;
    }
    if (!last) { bannerKey = ''; banner.replaceChildren(); return; }
    const key = `last|${last.id}`;
    if (key === bannerKey) return;
    bannerKey = key;
    const build = last.kind === 'build';
    const r = last.result;
    const name = (id) => model.byId.get(id)?.key ?? id;
    const took = last.started && last.ended ? clock(Date.parse(last.ended) - Date.parse(last.started)) : null;
    const commits = r?.git?.commits ?? [];
    const committed = commits.length ? `${plural(commits.length, 'commit')} on ${r.git.branch ?? 'the branch'}. Nothing was pushed.` : null;
    let title, text;
    if (last.state === 'stopped') [title, text] = build ? [r?.cleanup?.git ? 'Build stopped and cleaned up' : 'Build stopped', cleanupWords(r, name)] : ['Review stopped', 'Nothing further started. The last result is unchanged.'];
    else if (build) {
      const asked = (r?.stopped?.orders ?? []).filter((id) => model.byId.get(id)?.stored === 'question');
      const people = (r?.skipped ?? []).filter((id) => !r.held?.includes(id));
      title = last.state === 'done' ? 'Build finished' : asked.length ? 'Build stopped at a question' : 'Build stopped';
      text = [
        r ? `${plural(r.built.length, 'work order')} built${r.built.length ? `: ${r.built.map(name).join(', ')}` : ''}.` : null,
        committed,
        asked.length ? `${asked.map(name).join(', ')} asked a question.` : r?.stopped ? `Not finished: ${r.stopped.why}` : null,
        r?.stopped && r.git ? 'That step’s changes are uncommitted in the working tree, for you to look at.' : null,
        people.length ? `Left for a person, or waiting on one: ${people.map(name).join(', ')}.` : null,
        r?.held?.length ? `Held, or waiting on a held order: ${r.held.map(name).join(', ')}.` : null,
        uncoveredWords(r?.uncovered).trim() || null,
        !r ? last.error : null,
      ].filter(Boolean).join(' ');
    } else {
      title = last.state === 'done' ? 'Review finished' : 'Review failed';
      text = last.state === 'done' ? `Checks: ${checkWords(r?.checks)}.${uncoveredWords(r?.uncovered)} The app was held against the wireframes.` : last.error;
    }
    const branch = build && last.state === 'stopped' ? r?.cleanup?.branch : null;
    const el = h(`div.bl-banner.end${last.state === 'done' ? '' : '.bad'}`, { attrs: { role: 'status' } },
      h('div.bl-banner-top',
        h('div.bl-banner-t', h('b', title, took ? h('span.bl-took', ` in ${took}`) : null), h('span', { title: text }, text)),
        h('div.bl-banner-acts',
          branch ? h('button.btn.sm', { type: 'button', onclick: () => copyBranch(branch) }, 'Copy branch name') : null,
          build ? h('button.btn.sm', { type: 'button', onclick: () => onView('runs') }, 'What it cost') : null,
          build && !ctx.last.result?.built?.length ? null : h('button.btn.sm', { type: 'button', onclick: () => onView('review') }, build ? 'Review it' : last.state === 'done' ? 'See the result' : 'Open Review'),
          h('button.icon-btn', { type: 'button', attrs: { 'aria-label': 'Dismiss' }, onclick: ctx.onDismiss }, icon('x')))),
      build && last.state === 'stopped' && r?.cleanup ? cleanupList(null, { ended: true, result: r }) : null);
    banner.replaceChildren(el);
    enter(el, { y: -6 });
  }

  async function copyBranch(branch) {
    try {
      await navigator.clipboard.writeText(branch);
      toast('Copied the branch name.');
    } catch {
      toast(`The branch is ${branch}.`, { quiet: true });
    }
  }

  function tick(live) {
    const time = banner.querySelector('.bl-clock');
    if (time) time.textContent = clock(Date.now() - Date.parse(live.started));
    const line = banner.querySelector('.bl-line');
    if (line && line.textContent !== live.line) { line.textContent = live.line; line.title = live.line; }
  }

  function paintPicks(model, ctx) {
    const ids = [...ctx.picked];
    picks.hidden = !ids.length || Boolean(ctx.live);
    if (picks.hidden) return;
    const set = ctx.pickedSet;
    const days = set.orders.reduce((n, x) => n + x.order.est, 0);
    const more = set.added.length;
    picks.classList.toggle('warn', more > 0);
    const keys = (list) => list.map((x) => x.key).join(', ');
    clear(picks,
      more ? h('i.bl-warn-m', { attrs: { 'aria-hidden': 'true' } }, '!') : null,
      h('div',
        h('b', more ? `Builds ${set.orders.length}, not ${ids.length}` : `${ids.length} selected`),
        h('span', more
          ? `${keys(set.added)} ${more === 1 ? 'comes' : 'come'} first: ${ids.length === 1 ? 'the order you picked waits' : 'what you picked waits'} for ${more === 1 ? 'it' : 'them'}. ${amount(ctx.settings, days)} of work in all.`
          : `${amount(ctx.settings, days)} of work`)),
      h('button.btn.sm.quiet', { type: 'button', onclick: onClearPick }, 'Clear'),
      h('button.btn.sm.pri', { type: 'button', data: { primary: '1' }, onclick: onBuildPicked, disabled: !set.orders.length },
        more ? `Build these ${set.orders.length}` : `Build ${set.orders.length} selected`, set.orders.length ? kbd() : null));
  }

  return {
    top, banner, list: listSec, picks,
    render(model, ctx) {
      paintTop(model, ctx);
      paintBanner(model, ctx);
      paintList(model, ctx);
      paintPicks(model, ctx);
    },
    tick,
    row: (key) => rowOf.get(key),
    /** The rows on screen, in order. */
    rows: () => [...groups.querySelectorAll('.bl-r')],
  };
}
