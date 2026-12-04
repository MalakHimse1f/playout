// The spec tree in Decide's left pane: the spec as it builds. The Background first, then Given, When and
// Then, growing with each choice. Lines are kept between drawings, so a new one floats in, a dropped one
// leaves, a rewritten Given flashes and a confirmed Then lands.
// `spectree-model.js` says what the tree holds; this file only draws it.

import { cardBadge } from '../comments/pins.js';
import { h, plural, reducedMotion } from '../ui.js';
import { badge, threadsOfDecision, threadsOn } from './threads.js';
import { landed, rewritten, specTree } from './spectree-model.js';

const LEAVE_MS = 520;

/** A line of the tree: what grows and shrinks is `.spt-in`; a comment badge sits outside it, uncut. */
const line = (cls, ...inside) => h(`div.spt-n${cls}`, h('div.spt-in', ...inside));
const word = (text) => h('span.gk', text);
/** A line opened with the pointer keeps no focus ring behind it: selected is a fill. A key press keeps it. */
const opens = (fn) => (e) => { if (e.detail > 0) e.currentTarget.blur(); fn(); };

/** Replaces the badge a line carries, if any. */
function setBadge(el, node) {
  el.querySelector(':scope > .cp-badge')?.remove();
  if (node) el.append(node);
}

/**
 * createSpecTree({ host, openFact(id), openDecision(id), openGiven(id), openSettled() }) → { count, paint(data) }
 * `data`: { view, mode, factId, decisionId, givenId, sel, picks, factsDone, settled: { all, scenarios, rules } }
 * A Given is opened by its first scenario's id.
 * `count`: the "N of M scenarios decided" meter, placed by the caller under the tree.
 */
export function createSpecTree({ host, openFact, openDecision, openGiven, openSettled }) {
  host.classList.add('spt-tree');
  const countText = h('span');
  const bar = h('i');
  const count = h('div.spt-count', countText, h('div.meter', bar));
  let before = null;
  let currentKey = null;

  const kinds = {
    feature: {
      make: () => line('.spt-feat', h('p', h('b', 'Feature'), ' ', h('span'))),
      fill: (el, x) => { el.querySelector('p > span').textContent = x.title; },
    },
    head: {
      make: () => line('.spt-head', h('h4', h('span'), h('em'))),
      fill: (el, x) => { el.querySelector('h4 > span').textContent = x.text; el.querySelector('em').textContent = x.note ?? ''; },
    },
    note: {
      make: () => line('.spt-note', h('p.pane-note')),
      fill: (el, x) => { el.querySelector('p').textContent = x.text; },
    },
    rule: { make: () => line('.spt-rule', h('hr')), fill: () => {} },
    fact: {
      make(x) {
        const button = h('button.spt-row', { type: 'button', onclick: opens(() => openFact(x.id)) }, h('i.spt-dot'),
          h('span.spt-body', h('span.spt-w', word(''), ' ', h('span.spt-a'), h('span.spt-tags'))));
        return line('.spt-fact', button);
      },
      fill(el, x) {
        const button = el.querySelector('.spt-row');
        button.dataset.f = x.id;
        button.title = x.state === 'done' ? x.question : x.state === 'asked' ? `${x.question} Asked engineering to price it.` : `${x.question} Proposed by the research, not confirmed.`;
        el.querySelector('.gk').textContent = x.label;
        const answer = el.querySelector('.spt-a');
        answer.textContent = x.text;
        answer.classList.toggle('spt-soft', x.state !== 'done');
        el.querySelector('.spt-tags').replaceChildren(...[x.state === 'asked' ? h('span.tag', 'asked') : null, x.assumed ? h('span.tag', 'assumed') : null].filter(Boolean));
        el.querySelector('.spt-dot').dataset.s = x.cur ? 'cur' : x.state;
        button.classList.toggle('on', x.cur);
        setBadge(el, badge(x.threads));
      },
    },
    given: {
      make() {
        const el = line('.spt-given', h('button.spt-row.spt-grow', { type: 'button', onclick: opens(() => openGiven(el.dataset.g)) }, h('span.spt-body', word('Given'), ' ', h('span.spt-gt'))));
        return el;
      },
      fill(el, x) {
        el.dataset.g = x.id;
        const button = el.querySelector('.spt-row');
        el.querySelector('.spt-gt').textContent = x.text;
        button.title = `Where ${x.ids.length === 1 ? 'this scenario starts' : `these ${x.ids.length} scenarios start`}. Open it.`;
        button.classList.toggle('on', x.cur);
        button.setAttribute('aria-current', x.cur ? 'step' : 'false');
        setBadge(el, badge(x.threads));
      },
    },
    scenario: {
      make(x) {
        const button = h('button.spt-row', { type: 'button', data: { d: x.id }, onclick: opens(() => openDecision(x.id)) }, h('i.spt-dot'),
          h('span.spt-body',
            h('span.spt-w', word('When'), ' ', h('span.spt-wt'), h('span.spt-tags')),
            h('span.spt-then', h('span.spt-then-in', word('Then'), ' ', h('span.spt-tt')))));
        const el = line('.spt-scn.dc-step', button);
        el.dataset.step = x.id;
        return el;
      },
      fill(el, x) {
        const button = el.querySelector('.spt-row');
        button.title = x.title;
        button.classList.toggle('on', x.cur);
        button.classList.toggle('spt-shut', !x.open);
        button.setAttribute('aria-current', x.cur ? 'step' : 'false');
        el.querySelector('.spt-wt').textContent = x.when;
        el.querySelector('.spt-tags').replaceChildren(...x.tags.map((t) => h('span.tag', t)));
        const then = el.querySelector('.spt-then');
        if (x.then) el.querySelector('.spt-tt').textContent = x.then; // kept while it folds away
        then.classList.toggle('on', Boolean(x.then));
        then.classList.toggle('spt-try', x.tentative);
        then.setAttribute('aria-hidden', x.then ? 'false' : 'true');
        el.querySelector('.spt-dot').dataset.s = x.cur ? 'cur' : x.done ? 'done' : 'open';
        setBadge(el, cardBadge(x.threads));
      },
    },
    dropped: {
      make(x) {
        const el = line('.spt-off.dc-step', h('button.spt-row', { type: 'button', data: { d: x.id }, onclick: opens(() => openDecision(x.id)) }, h('i.spt-dot', { data: { s: 'off' } }), h('span.spt-body', h('span.spt-w'))));
        el.dataset.step = x.id;
        return el;
      },
      fill: (el, x) => { el.querySelector('.spt-w').textContent = x.title; setBadge(el, cardBadge(x.threads)); },
    },
    settled: {
      make: () => line('.spt-conv', h('button.spt-row', { type: 'button', onclick: opens(() => openSettled()) }, h('i.spt-dot', { data: { s: 'conv' } }),
        h('span.spt-body', h('span.spt-w', 'Nobody has to decide these'), h('span.spt-sub')))),
      fill(el, x) {
        el.querySelector('.spt-sub').textContent = x.text;
        el.querySelector('.spt-row').classList.toggle('on', x.on);
        setBadge(el, badge(x.threads));
      },
    },
  };

  /** The tree as a flat list of lines, each with the key it keeps from one drawing to the next. */
  function lines(tree, data) {
    const record = data.view.record;
    const feature = { k: 'feature', kind: 'feature', title: tree.title };
    const out = [];
    const bg = tree.background;
    if (!bg.total) {
      out.push(feature, { k: 'none', kind: 'note', text: 'Nothing here yet. The facts open the spec as its Background, and each decision you make becomes a scenario in this tree.' });
      return out;
    }
    out.push({ k: 'h:bg', kind: 'head', text: 'Background', note: `${bg.confirmed} of ${bg.total} confirmed` });
    out.push(...bg.lines.map((x) => ({ ...x, k: x.key, kind: 'fact', threads: threadsOn(record, 'fact', x.id) })));
    out.push({ k: 'rule', kind: 'rule' }, feature);
    if (!tree.drawn) {
      out.push({ k: 'wait', kind: 'note', text: data.factsDone ? 'The scenarios appear here once the decisions are drawn.' : 'The scenarios start once the facts are confirmed.' });
      return out;
    }
    const onGiven = (ids) => (record.comments ?? []).filter((c) => c.on.kind === 'decision' && ids.includes(c.on.ref) && c.pin?.at === 'given');
    out.push(...tree.items.map((x) => ({ ...x, k: x.key, kind: x.type, threads: x.type === 'scenario' ? threadsOfDecision(record, x.id) : onGiven(x.ids) })));
    if (tree.dropped.length) {
      out.push({ k: 'h:off', kind: 'head', text: 'Not on the path' });
      out.push(...tree.dropped.map((x) => ({ ...x, k: x.key, kind: 'dropped', threads: threadsOfDecision(record, x.id) })));
    }
    const sl = data.settled;
    out.push({ k: 'h:conv', kind: 'head', text: 'Settled by convention', note: String(sl.all.length) });
    out.push({
      k: 'conv', kind: 'settled', on: data.mode === 'settled',
      text: `${plural(sl.scenarios.length, 'scenario')}, ${plural(sl.rules.length, 'plain rule')}`,
      threads: sl.all.flatMap((l) => threadsOn(record, 'decision', l.id)),
    });
    return out;
  }

  function reconcile(list, first) {
    const old = new Map([...host.children].filter((e) => !e.classList.contains('spt-leaving')).map((e) => [e.dataset.k, e]));
    let prev = null;
    list.forEach((x, i) => {
      let el = old.get(x.k);
      if (el) old.delete(x.k);
      else {
        el = kinds[x.kind].make(x);
        el.dataset.k = x.k;
        if (!reducedMotion()) {
          el.classList.add('spt-entering');
          el.style.transitionDelay = `${first ? Math.min(i, 14) * 35 : 0}ms`;
          // two frames: the folded state has to be drawn once before it can unfold
          requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('spt-entering')));
          setTimeout(() => { el.style.transitionDelay = ''; }, 1100);
        }
      }
      const after = prev ? prev.nextElementSibling : host.firstElementChild;
      if (after !== el) host.insertBefore(el, after);
      prev = el;
      kinds[x.kind].fill(el, x);
    });
    for (const el of old.values()) {
      if (reducedMotion()) { el.remove(); continue; }
      el.classList.add('spt-leaving');
      el.inert = true;
      // it keeps no name a lookup could find while it goes
      el.querySelector('[data-d]')?.removeAttribute('data-d');
      delete el.dataset.step;
      setTimeout(() => el.remove(), LEAVE_MS);
    }
  }

  const replay = (el, cls) => {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
  };

  /** Keeps the line in hand in view, without scrolling anything but the tree. */
  function follow(el) {
    if (!el || !host.clientHeight) return;
    const box = host.getBoundingClientRect(), r = el.getBoundingClientRect();
    const down = r.bottom + 40 - box.bottom, up = box.top + 28 - r.top;
    const by = down > 0 ? down : up > 0 ? -up : 0;
    if (by) host.scrollBy({ top: by, behavior: reducedMotion() ? 'instant' : 'smooth' });
  }

  function paint(data) {
    const tree = specTree(data);
    const first = before === null;
    reconcile(lines(tree, data), first);
    const find = (key) => [...host.children].find((e) => e.dataset.k === key && !e.classList.contains('spt-leaving'));
    if (before) {
      for (const key of rewritten(before, tree)) replay(find(key), 'spt-changed');
      for (const key of landed(before, tree)) replay(find(key), 'spt-landed');
    }
    before = tree;
    countText.textContent = tree.total ? `${tree.decided} of ${tree.total} scenarios decided` : `${tree.background.confirmed} of ${tree.background.total} facts confirmed`;
    const share = tree.total ? tree.decided / tree.total : tree.background.total ? tree.background.confirmed / tree.background.total : 0;
    bar.style.setProperty('--v', share);
    count.hidden = !tree.background.total;
    const now = tree.items.find((x) => x.cur)?.key ?? tree.background.lines.find((x) => x.cur)?.key ?? null;
    if (now !== currentKey) {
      currentKey = now;
      // after the line has had a moment to unfold
      setTimeout(() => follow(now && find(now)), first ? 420 : 120);
    }
  }

  return { count, paint };
}
