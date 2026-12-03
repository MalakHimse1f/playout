// The backlog page: the slice as the parent item, the running or last build, the plan strip, one row per
// work order in groups, then what needs no build work and slice 2. A page, not a canvas.

import { clear, clock, enter, flip, h, icon, menu, plural } from '../ui.js';
import { GROUPINGS, STATES, VIEWS, amount, groupsOf, num, unitShort, unitWord, viewById, viewCount, whyNotBuild } from './model.js';
import { checkWords } from './progress.js';

/** The round mark of a state, drawn in CSS from data-s. */
export const glyph = (state) => h('i.bl-g', { data: { s: state }, title: STATES[state]?.name ?? state, attrs: { 'aria-label': STATES[state]?.name ?? state, role: 'img' } });

/** A work order's short key as a small button that opens it. */
export const keyChip = (item, onOpen) => h('button.bl-k', {
  type: 'button', title: `${item.key} ${item.order.title}: ${STATES[item.state].name.toLowerCase()}`,
  onclick: (e) => { e.stopPropagation(); onOpen(item.id); },
}, item.key);

/** The view menu, for the widths where the left pane is a drawer. */
export function viewButton(model, current, onView, label) {
  const btn = h('button.btn.sm.bl-viewbtn', { type: 'button', attrs: { 'aria-label': 'Choose a view', 'aria-haspopup': 'menu' } }, label ?? (viewById(current).page ? 'Views' : viewById(current).label), icon('chev'));
  btn.addEventListener('click', () => {
    const items = [];
    let group = null;
    for (const v of VIEWS) {
      if (group && v.group !== group) items.push('sep');
      group = v.group;
      const n = viewCount(model, v.id);
      items.push({ label: n == null ? v.label : `${v.label} (${n})`, checked: v.id === current, on: () => onView(v.id) });
    }
    menu(btn, items, { align: 'start' });
  });
  return btn;
}

export function backlogList({ onOpen, onPick, onGroup, onView, onClearPick, onBuildPicked }) {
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
    const slices = model.slice2.length ? 2 : 1;
    const more = model.moreSaves > 0
      ? h('b', `${model.inflight + 1} in flight would finish ${amount(settings, model.moreSaves)} sooner.`)
      : h('b', 'More in flight would not finish sooner.');
    const stat = (n, label) => h('div.bl-num', h('b', n), h('span', label));
    refill(top, [
      h('div.bl-title',
        h('span.bl-chip', model.key),
        h('h1', record.title),
        h('span.bl-of', `${settings.playbook?.words?.slice ?? 'slice'} 1 of ${slices}`),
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
    if (item.state === 'inflight') tags.push(h('span.tag.ink.bl-flying', 'in flight'));
    if (item.state === 'queued') tags.push(h('span.tag', 'in this build'));
    if (item.state === 'failed') tags.push(h('span.tag.ink', 'stopped'));
    if (item.state === 'question') tags.push(h('span.tag.bl-q', 'question'));
    if (item.state === 'held') tags.push(h('span.tag.ink', 'held'));
    if (item.comments.length) tags.push(h('span.tag.ink', { title: item.comments.map((c) => `${c.author}: ${c.text}`).join('\n') }, item.comments.length > 1 ? `${item.comments.length} open comments` : 'open comment'));
    tags.push(item.person ? h('span.tag.ink', { title: item.personBecause }, 'person first') : h('span.tag', 'agent-ready'));
    if (item.order.kind === 'enabling') tags.push(h('span.tag', { title: 'A foundation several scenarios need' }, 'enabling'));
    if (item.scenario?.standIn) tags.push(h('span.tag', { title: 'Ships a thinner option for now' }, 'stand-in'));

    let under;
    if (item.state === 'question') under = h('span.bl-under.bl-asks', item.question || 'An open question.');
    else if (item.state === 'held' && item.askedUpstream.length) under = h('span.bl-under', `Held behind the question on ${item.askedUpstream.map((id) => model.byId.get(id).key).join(', ')}`);
    else if (item.gone) under = h('span.bl-under', 'Its scenario is no longer in slice 1');
    else if (!item.scenario) under = h('span.bl-under', 'Enabling work, no scenario of its own');
    else if (item.scenario.kind === 'settled') under = h('span.bl-under', { title: item.scenario.title }, `By convention: ${item.scenario.title}`);
    else under = h('span.bl-under', { title: `${item.scenario.title}: ${item.choice}` }, `${item.scenario.title} · ${item.choice ?? ''}`);

    const blockers = item.state === 'done' ? [] : item.openBlockers;
    const shown = blockers.slice(0, blockers.length > 3 ? 2 : 3);
    const waitTitle = blockers.map((b) => `${model.byId.get(b.id).key}: ${b.file ? `both change ${b.file}` : 'must be done first'}`).join('\n');
    const pickable = !ctx.live && ctx.canBuild && !whyNotBuild(model, item);
    return [
      h('button.bl-ck', {
        type: 'button', disabled: !pickable, tabIndex: -1,
        attrs: { 'aria-label': `Select ${item.key} for a build`, 'aria-pressed': String(ctx.picked.has(item.id)) },
        title: pickable ? 'Select for a build (X)' : '',
        onclick: (e) => { e.stopPropagation(); onPick(item.id); },
      }, h(`i.box${ctx.picked.has(item.id) ? '.on' : ''}`)),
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
      if (!model.without.length) out.push(h('p.bl-none', 'Every scenario in slice 1 has a work order.'));
      for (const s of model.without) {
        const el = row(`none:${s.id}`, '.bl-r-x', { scenario: s.id }, () => onOpen(`none:${s.id}`));
        el.classList.toggle('on', ctx.selected === `none:${s.id}`);
        refill(el, [h('span'), glyph('waiting'), h('span.bl-id', 'check'), h('span.bl-t', h('b', s.title), h('span.bl-under', s.then)),
          h('span.bl-tags', h('span.tag', 'at release')), h('span.bl-by'), h('span.bl-est', `${num(s.cost?.n ?? 0)} ${u}`), h('span'), h('span.bl-days')]);
        out.push(el);
      }
    }
    if (viewId === 'all' || viewId === 'slice2') {
      out.push(groupHead('slice2', 'Slice 2', 'decided, waits until slice 1 ships', model.slice2.length));
      if (!model.slice2.length) out.push(h('p.bl-none', 'Nothing waits for a later slice.'));
      for (const s of model.slice2) {
        const el = row(`s2:${s.id}`, '.bl-r-x', { scenario: s.id }, () => onOpen(`s2:${s.id}`));
        el.classList.toggle('on', ctx.selected === `s2:${s.id}`);
        refill(el, [h('span'), glyph('held'), h('span.bl-id', 'S2'), h('span.bl-t', h('b', s.title), h('span.bl-under', s.choice ?? s.then)),
          h('span.bl-tags', h('span.tag', 'already decided')), h('span.bl-by', h('span.dimmer', 'slice 1')), h('span.bl-est', `${num(s.cost?.n ?? 0)} ${u}`), h('span'), h('span.bl-days', 'later')]);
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
    const grouped = viewId === 'slice2' ? [] : groupsOf(model, viewId, ctx.group);
    const asked = viewId === 'questions' ? model.planQuestions : [];
    const notesOnly = asked.length > 0 && !items.length;

    clear(bar,
      viewButton(model, viewId, onView),
      h('h2', h('span', view.label), h('em', String(viewId === 'slice2' ? model.slice2.length : items.length + asked.length))),
      viewId === 'slice2' || notesOnly ? null : h('div.bl-group', h('span', 'Group by'),
        h('div.seg', { attrs: { role: 'group', 'aria-label': 'Group by' } }, GROUPINGS.map((g) => h(`button${ctx.group === g.id ? '.on' : ''}`, {
          type: 'button', attrs: { 'aria-pressed': String(ctx.group === g.id) }, onclick: () => onGroup(g.id),
        }, g.label)))));
    clear(cols, h('span'), h('span'), h('span', 'ID'), h('span', 'Work order'), h('span.bl-tags', 'Labels'), h('span.bl-by', 'Blocked by'), h('span.bl-est', 'Est.'), h('span.bl-own'), h('span.bl-days', 'Days'));

    cols.hidden = notesOnly;

    const next = [];
    if (viewId !== 'slice2' && !items.length && !asked.length) {
      const [title, text] = EMPTY[viewId] ?? ['Nothing here', ''];
      next.push(h('div.bl-empty', h('h3', title), h('p', text), h('button.btn.sm', { type: 'button', onclick: () => onView('all') }, 'Show all work')));
    }
    for (const g of grouped) {
      next.push(groupHead(g.id, g.title, g.note, g.items.length, g.state));
      for (const item of g.items) {
        const el = row(item.id, '', { id: item.id }, () => onOpen(item.id));
        el.dataset.state = item.state;
        el.classList.toggle('on', ctx.selected === item.id);
        el.classList.toggle('picked', ctx.picked.has(item.id));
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
  function paintBanner(model, ctx) {
    const { live, last } = ctx;
    if (live) {
      const build = live.kind === 'build';
      const running = [...live.orders].filter(([, s]) => s === 'inflight').map(([id]) => model.byId.get(id)?.key).filter(Boolean);
      const facts = build
        ? [running.length ? `${running.join(' and ')} in flight` : 'Starting', live.batches ? `step ${live.batch || live.batches} of ${live.batches}` : null, live.total ? `${live.finished} of ${live.total} finished` : null]
        : [live.checks.length ? live.checks.map((c) => `${c.name} ${c.state.replace('_', ' ')}`).join(', ') : live.doing ? null : 'Starting', { compare: 'comparing with the wireframes', reviewer: 'a reviewing agent is reading', fix: 'one build call is fixing the findings' }[live.doing]];
      const key = `live|${live.id}|${facts.join()}`;
      if (key !== bannerKey) {
        const fresh = !bannerKey.startsWith(`live|${live.id}|`);
        bannerKey = key;
        const el = h('div.bl-banner.run', { attrs: { role: 'status' } },
          h('i.job-dot'),
          h('div.bl-banner-t',
            h('b', build ? 'Building' : 'Reviewing'),
            h('span', facts.filter(Boolean).join(' · ')),
            h('code.bl-line')),
          h('span.bl-clock'),
          ctx.canBuild ? h('button.btn.sm', { type: 'button', onclick: ctx.onStop }, icon('stop'), 'Stop') : null,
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
    let title, text;
    if (last.state === 'stopped') [title, text] = build ? ['Build stopped', 'Stopped before it finished. What an agent had already changed in the repository stays.'] : ['Review stopped', 'Nothing further started. The last result is unchanged.'];
    else if (build) {
      const asked = (r?.stopped?.orders ?? []).filter((id) => model.byId.get(id)?.stored === 'question');
      const people = (r?.skipped ?? []).filter((id) => !r.held?.includes(id));
      title = last.state === 'done' ? 'Build finished' : asked.length ? 'Build stopped at a question' : 'Build stopped';
      text = [
        r ? `${plural(r.built.length, 'work order')} built${r.built.length ? `: ${r.built.map(name).join(', ')}` : ''}.` : null,
        asked.length ? `${asked.map(name).join(', ')} asked a question.` : r?.stopped ? `Not finished: ${r.stopped.why}` : null,
        people.length ? `Left for a person, or waiting on one: ${people.map(name).join(', ')}.` : null,
        r?.held?.length ? `Held, or waiting on a held order: ${r.held.map(name).join(', ')}.` : null,
        !r ? last.error : null,
      ].filter(Boolean).join(' ');
    } else {
      title = last.state === 'done' ? 'Review finished' : 'Review failed';
      text = last.state === 'done' ? `Checks: ${checkWords(r?.checks)}. The app was held against the wireframes.` : last.error;
    }
    const el = h(`div.bl-banner.end${last.state === 'done' ? '' : '.bad'}`, { attrs: { role: 'status' } },
      h('div.bl-banner-t', h('b', title, took ? h('span.bl-took', ` in ${took}`) : null), h('span', { title: text }, text)),
      h('div.bl-banner-acts',
        build ? h('button.btn.sm', { type: 'button', onclick: () => onView('runs') }, 'What it cost') : null,
        build && !ctx.last.result?.built?.length ? null : h('button.btn.sm', { type: 'button', onclick: () => onView('review') }, build ? 'Review it' : last.state === 'done' ? 'See the result' : 'Open Review'),
        h('button.icon-btn', { type: 'button', attrs: { 'aria-label': 'Dismiss' }, onclick: ctx.onDismiss }, icon('x'))));
    banner.replaceChildren(el);
    enter(el, { y: -6 });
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
    clear(picks,
      h('div', h('b', `${ids.length} selected`),
        h('span', `${set.added.length ? `plus ${set.added.map((x) => x.key).join(', ')} that ${set.added.length === 1 ? 'it waits' : 'they wait'} for · ` : ''}${amount(ctx.settings, days)} of work`)),
      h('button.btn.sm.quiet', { type: 'button', onclick: onClearPick }, 'Clear'),
      h('button.btn.sm.pri', { type: 'button', onclick: onBuildPicked, disabled: !set.orders.length }, `Build ${plural(set.orders.length, 'order')}`));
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
