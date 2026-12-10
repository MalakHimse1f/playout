// Scope: slice 1 and slice 2 side by side, each against the allowance. One card per decision (its chosen
// option and cost) and one per scenario by convention (those never move). Over the allowance, the smallest
// cut that fits is proposed, never applied silently. Engineering corrects prices, signs off, grants exceptions.

import { holds } from '../../../core/seats.js';
import * as H from '/core/history.js';
import * as R from '/core/record.js';
import { formatMinutes, formatMinutesRange, formatOptionSize, formatTokenRange, isAgentTime } from '/core/sizing.js';
import { askException, engineerName, signoffButton } from '../bar/asks.js';
import { stateBlock } from '../chrome.js';
import { bump, clear, dialog, flip, h, icon, keys, modKey, plural, relTime, seatName, toast } from '../ui.js';
import { flagName } from './common.js';
import { long, short, range } from '../decide/words.js';
import { compose, openOnes, stateWord, threadSections, threadsOfDecision, threadsOn } from '../decide/threads.js';
import { cardBadge, createPins } from '../comments/pins.js';
import { canvasZoom } from '../zoom.js';
import { scopeDrawings } from '../comments/steps.js';
import { repriceDialog } from './decide.js';
import { api, jobId } from '../api.js';
import { createScopePictures } from '../scope/picture.js';
import { overWhy, ruleDetailItems, sliceOneOpenComments, stuckWords } from '../scope/words.js';
import { allowanceFrom } from '../settings/rules.js';
import { sourceWords } from '../layout/names.js';
import { disclosure } from '../controls.js';

const LOGGED = { 'set-slice': 'moved', 'set-thin': 'thinned', reprice: 'repriced', 'sign-off': 'signed off', exception: 'granted an exception', 'ask-signoff': 'asked to sign off', 'ask-exception': 'asked for an exception', restore: 'restored' };

export default {
  id: 'scope',
  label: 'Scope',

  status(view) {
    if (!view?.has.decisions) return 'empty';
    const line = (id) => view.ready.find((l) => l.id === id);
    if (!line('open')?.pass) return 'ready';
    if (!line('allowance')?.pass) return 'needs you';
    return 'done';
  },

  mount(ctx) {
    const { left, center, right, state, actions, frame } = ctx;
    const ui = { sel: null, thread: null, ignored: null };
    const els = new Map(); // card key → element, kept so moves glide
    let lastTotals = '';

    const S = () => state.get();
    const view = () => S().view;
    const record = () => S().view?.record;
    const sn = () => R.sliceNumber(record() ?? {});
    const settings = () => S().project?.settings ?? {};
    const seat = () => S().me?.seat ?? 'lead';
    const isEng = () => holds(seat(), ['engineering', 'lead']);
    const decisionById = (id) => view()?.decisions.find((d) => d.id === id) ?? null;
    const look = () => ({ decision: decisionById, unit: settings().unit ?? 'days', kits: S().kits, settled: (id) => (record()?.stage.decisions?.settled ?? []).find((l) => l.id === id) });
    const tctx = { ...ctx, repaint: () => paint() };

    // ---------- panes ----------
    const lbody = h('div.pane-b.sco-left');
    left.append(h('div.pane-h', h('h2', 'Scope'), h('p', 'What ships first, and what waits')), lbody);
    const head = h('header.sco-head');
    const col1 = column(1);
    const col2 = column(2);
    const board = h('div.sco-board', col1.el, col2.el);
    const wrap = h('div.sco-wrap', head, board);
    const canvas = h('div.canvas.sco-cv', wrap);
    center.append(canvas);

    // ---------- comment mode: a click pins a comment on a card, which carries a badge for it ----------
    const commentButton = h('button.btn.quiet.sm', { type: 'button', title: 'Comment on a card (C)', data: { cpToggle: '' }, onclick: () => comment() }, icon('plus'), 'Comment', h('kbd', 'C'));
    const zoom = canvasZoom({ canvas, content: wrap });
    const sep = h('i.dc-dsep');
    const dock = h('div.dc-dock.cp-dock', { data: { cp: '' }, attrs: { role: 'toolbar', 'aria-label': 'Scope' } }, commentButton, sep, zoom.el);
    frame.onCleanup(() => zoom.destroy());
    frame.onCleanup(zoom.keys(() => Boolean(view()?.has.decisions)));
    center.append(dock);
    center.classList.add('cp-docked');
    frame.onCleanup(() => center.classList.remove('cp-docked'));
    const pins = createPins({
      ctx, host: center, drawings: scopeDrawings(ctx, center), inside: '.sco-board', miss: 'Click a card to comment on it.',
      onOpen: (id) => { ui.thread = id; paintRight(); },
      onPaint: (list) => { commentButton.hidden = sep.hidden = !list.length; dock.hidden = !view()?.has.decisions; },
    });
    const comment = () => { if (!pins.toggle()) toast('The cards show here once there are decisions.', { quiet: true }); };
    frame.onCleanup(keys('c', comment));

    function column(n) {
      const total = h('div.sco-total');
      const meter = h('div.sco-meter');
      const note = h('p.sco-note');
      const list = h('div.sco-list', { attrs: { role: 'list', 'aria-label': `Slice ${n}` } });
      const conv = h('div.sco-list.sco-conv-list');
      const convHead = h('h4.sco-sub');
      const el = h(`section.sco-col.s${n}`, { data: { slice: n } },
        h('div.sco-col-h', h('b', `Slice ${n}`), h('span', n === 1 ? 'ships first' : 'next, already decided')),
        total, meter, note, list, convHead, conv);
      return { el, total, meter, note, list, conv, convHead };
    }

    // ---------- what is on the board ----------
    function cardsOf() {
      const v = view();
      const rec = v.record;
      const one = v.scenarios[1], two = v.scenarios[2];
      const proposed = proposal();
      const cut = ui.ignored && ui.ignored === JSON.stringify(proposed) ? [] : proposed;
      const cutOf = (id) => (Array.isArray(cut) ? cut.find((c) => c.decision === id) : null);
      const cards = [];
      for (const s of one.filter((x) => x.kind !== 'settled')) cards.push({ key: s.id, slice: 1, s, d: decisionById(s.id), cut: cutOf(s.id) });
      for (const s of two) cards.push({ key: rec.thin[s.id] ? `${s.id}:full` : s.id, slice: 2, s, d: decisionById(s.id), full: Boolean(rec.thin[s.id]), cut: null });
      const open = v.path.filter((d) => !rec.choices[d.id]).map((d) => ({ key: `${d.id}:open`, slice: R.sliceOf(rec, d.id), d, open: true }));
      const conv = one.filter((x) => x.kind === 'settled').map((s) => ({ key: `conv:${s.id}`, slice: 1, s, conv: true }));
      return { cards: [...cards, ...open], conv };
    }

    function proposal() {
      const v = view();
      if (!v?.totals?.over || exceptionFor(v.totals)) return [];
      try { return v.cut; } catch { return { stuck: true }; }
    }

    // ---------- painting ----------
    function paint(animate = true) {
      const v = view();
      if (!v) return;
      if (!v.has.decisions) {
        clear(wrap, h('div.fill.sco-fill', stateBlock({
          glyph: 'kit', title: 'Nothing to scope yet',
          text: v.has.facts ? 'Scope adds your choices up against the allowance. Choose in Decide first.' : 'Scope comes after Decide. The facts and the decisions come first.',
          acts: [h('button.btn.pri', { type: 'button', onclick: () => frame.go('decide') }, 'Go to Decide')],
        })));
        clear(right, h('div.sec', h('div.sec-k', 'Scope'), h('h3', 'Budgets, not gates'), h('p', `Your choices add up against the allowance. Over it, the smallest cut that fits is proposed. Nothing is thrown away: what does not fit waits in slice ${sn() + 1}, already decided.`)));
        clear(lbody, h('p.pane-note', 'The slices show here once there are decisions.'));
        return;
      }
      if (!wrap.contains(board)) clear(wrap, head, board);
      paintHead();
      paintBoard(animate);
      paintLeft();
      paintRight();
    }

    function paintHead() {
      const v = view();
      const t = v.totals;
      const unit = t.unit;
      const agent = isAgentTime(unit);
      const tok = agent && t.sizing?.tokens ? formatTokenRange(t.sizing.tokens) : '';
      const counts = agent && t.sizing?.counts
        ? `${plural(t.sizing.counts.scenarios, 'scenario')}, ${plural(t.sizing.counts.screens, 'screen')}, ${plural(t.sizing.counts.configurations, 'configuration')}, ${plural(t.sizing.counts.builds, 'build')}`
        : '';
      const ex = exceptionFor(t);
      const openN = v.path.filter((d) => !v.record.choices[d.id]).length;
      const limText = t.allowance != null ? (agent ? formatMinutes(t.allowance) : long(t.allowance, unit)) : '';
      const title = t.allowance == null ? `${long(t.slice1, unit)} in slice ${sn()}`
        : t.over ? `${long(t.over, unit, { about: false })} over${ex ? ', by exception' : ' the allowance'}`
          : agent ? `Fits: ${formatMinutes(t.slice1, { about: true })} of ${limText}` : `Fits: ${num(t.slice1)} of ${limText}`;
      const lead = t.allowance == null ? `No allowance is set, so nothing is checked against one. Engineering sets it in the project settings.${tok ? ` ${tok}.` : ''}`
        : t.over ? (ex ? `${ex.by} granted an exception: ${ex.why}` : `Your choices add up to ${long(t.slice1, unit)}${tok ? ` (${tok})` : ''}. Engineering takes ${limText} in one hand-off. Nothing you decided is thrown away: what does not fit waits in slice ${sn() + 1}, already decided.`)
          : `${t.allowance - t.slice1 > 0 ? `Slice ${sn()} has room for ${long(t.allowance - t.slice1, unit, { about: false })} more.` : `Slice ${sn()} uses the whole allowance.`}${tok ? ` ${tok}.` : ''}${counts ? ` Based on ${counts}.` : ''}${openN ? ` ${plural(openN, 'decision')} ${openN === 1 ? 'is' : 'are'} still open and not counted.` : ''}`;
      const go = layoutReady();
      clear(head,
        h('div.doc-k', h('span', 'Scope'), h('span', '·'), h('b', `allowance ${t.allowance != null ? limText : 'not set'}`), tok ? h('span', `· ${tok}`) : null, allowanceFrom(settings().allowance) ? h('span', `· ${allowanceFrom(settings().allowance)}`) : null),
        h('div.sco-title', h('h2', { class: { over: t.over && !ex } }, title),
          h('div.sco-go',
            h('button.btn', { type: 'button', class: { pri: go.ok }, disabled: !go.ok, onclick: () => frame.go('layout') }, 'Lay it out on every device', icon('arrow')),
            go.ok ? null : h('p.sco-why', go.why))),
        h('p', lead));
    }

    function layoutReady() {
      const v = view();
      const line = (id) => v.ready.find((l) => l.id === id);
      if (!line('open').pass) {
        const n = v.path.filter((d) => !v.record.choices[d.id]).length;
        return { ok: false, why: n ? `Decide the ${plural(n, 'open decision')} first.` : 'Confirm the facts in Decide first.' };
      }
      if (!line('allowance').pass) {
        const cut = proposal();
        return { ok: false, why: overWhy(Array.isArray(cut) && cut.length > 0, seat(), sn()) };
      }
      return { ok: true };
    }

    function exceptionFor(t) {
      return R.exceptionFor(record(), t.over) ?? null;
    }

    function paintBoard(animate) {
      const v = view();
      const t = v.totals;
      const unit = t.unit;
      const sig = `${t.slice1}|${t.slice2}`;
      const { cards, conv } = cardsOf();
      const keysNow = new Set([...cards, ...conv].map((c) => c.key));
      const before = [...els.values()].filter((el) => el.isConnected);
      const mutate = () => {
        for (const [k, el] of els) if (!keysNow.has(k)) { el.remove(); els.delete(k); }
        const place = (list, items) => {
          for (const c of items) {
            let el = els.get(c.key);
            const fresh = !el;
            if (fresh) { el = h('article.sco-card'); els.set(c.key, el); }
            fillCard(el, c);
            list.append(el);
            if (fresh && animate) el.classList.add('sco-new');
          }
        };
        place(col1.list, cards.filter((c) => c.slice === 1));
        place(col2.list, cards.filter((c) => c.slice === 2));
        place(col1.conv, conv);
      };
      if (animate) flip(before, mutate); else mutate();
      requestAnimationFrame(() => els.forEach((el) => el.classList.remove('sco-new')));

      // the totals and the meters
      const agent = isAgentTime(unit);
      const tok = agent && t.sizing?.tokens ? formatTokenRange(t.sizing.tokens) : '';
      const scale = Math.max(t.allowance ?? 0, t.slice1, t.slice2, 0.01);
      for (const [col, n, total] of [[col1, 1, t.slice1], [col2, 2, t.slice2]]) {
        const over = n === 1 ? t.over : 0;
        const limLabel = t.allowance != null ? (agent ? formatMinutes(t.allowance) : long(t.allowance, unit)) : '';
        clear(col.total,
          h('b', agent ? formatMinutes(total, { about: n === 1 && total > 0 }) : num(total)),
          h('span', t.allowance != null ? ` of ${limLabel}` : agent ? '' : ` ${unit}`),
          n === 1 && tok ? h('small.sco-tok', tok) : null);
        clear(col.meter,
          h('i.sco-fill', { style: { width: `${Math.min(total, t.allowance ?? total) / scale * 100}%` } }),
          over ? h('i.sco-over', { style: { left: `${t.allowance / scale * 100}%`, width: `${over / scale * 100}%` } }) : null,
          t.allowance != null ? h('i.sco-limit', { style: { left: `${t.allowance / scale * 100}%` }, title: `Allowance: ${limLabel}` }) : null);
        col.note.textContent = n === 1
          ? (t.allowance == null ? 'No allowance set' : over ? `${long(over, unit, { about: false })} over the allowance` : t.allowance - total > 0 ? `${long(t.allowance - total, unit, { about: false })} left` : 'Exactly at the allowance')
          : (total ? 'Decided, waiting for the next hand-off' : `Nothing waiting. Everything ships in slice ${sn()}.`);
        col.note.classList.toggle('over', Boolean(over));
      }
      col1.convHead.textContent = conv.length ? `By convention, ${long(t.settled, unit, { about: false })}. These never move.` : '';
      col1.convHead.hidden = !conv.length;
      if (!cards.some((c) => c.slice === 2)) {
        if (!col2.list.querySelector('.sco-empty')) col2.list.append(h('div.sco-empty', 'Drag a card here, or press Later on it, to ship it in the next slice.'));
      } else col2.list.querySelector('.sco-empty')?.remove();
      if (lastTotals && sig !== lastTotals) { bump(col1.total); bump(col2.total); }
      lastTotals = sig;
    }

    const pictures = createScopePictures();
    function fillCard(el, c) {
      const rec = record();
      const unit = settings().unit ?? 'days';
      el.className = 'sco-card';
      el.tabIndex = 0;
      el.dataset.key = c.key;
      el.dataset.d = c.conv ? convKey(c.s.id) : c.d?.id ?? c.s?.id ?? '';
      el.onclick = null; el.onkeydown = null; el.onpointerdown = null;
      el.removeAttribute('title');
      if (c.conv) {
        const key = convKey(c.s.id);
        const priced = rec.prices[c.s.id];
        const threads = threadsOn(rec, 'decision', c.s.id);
        const agent = isAgentTime(unit);
        const convEst = agent ? safe(() => R.optionSizing(rec, c.s, null, settings()), null) : null;
        const convCostText = convEst ? `${formatOptionSize(convEst.size)} · ${formatMinutes(convEst.minutes.n, { exact: true })}` : short(c.s.cost?.n ?? 0, unit);
        el.classList.add('conv');
        if (ui.sel === key) el.classList.add('is-sel');
        el.replaceChildren(...[
          h('div.sco-card-h', h('small', 'by convention'), h('span.sco-cost', { title: [convEst ? formatTokenRange(convEst.tokens) : range(c.s.cost, unit), c.s.cost?.basis].filter(Boolean).join('. ') }, convCostText)),
          h('b.sco-name', c.s.title),
          h('span.sco-src', { title: sourceWords(rec, c.s.source) }, sourceWords(rec, c.s.source)),
          priced ? h('div.sco-tags', h('span.tag', { title: priced.why }, `priced by ${priced.by}`)) : null, cardBadge(threads)].filter(Boolean));
        el.setAttribute('aria-label', `${c.s.title}, by convention, ${convCostText}. Fixed in slice ${sn()}.`);
        el.title = 'Settled by convention. It never moves.';
        el.onclick = () => select(key);
        el.onkeydown = (e) => { if (e.target === el && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); el.click(); } };
        return;
      }
      const d = c.d;
      if (c.open) {
        el.classList.add('open');
        el.replaceChildren(h('div.sco-card-h', h('small', d.title), h('span.sco-cost', 'open')), h('b.sco-name', 'Not decided yet'),
          h('button.lk', { type: 'button', onclick: (e) => { e.stopPropagation(); frame.go('decide'); } }, 'Decide it'),
          ...[cardBadge(threadsOfDecision(rec, d.id))].filter(Boolean));
        return;
      }
      const s = c.s;
      const must = d.must;
      const thin = Boolean(rec.thin[d.id]);
      const thinOpt = R.thinOption(d);
      const chosen = d.options.find((o) => o.id === rec.choices[d.id]?.option);
      const followed = c.slice === 2 && !c.full && rec.slice[d.id] !== 2;
      const threads = threadsOfDecision(rec, d.id);
      const signoff = settings().playbook?.signoff;
      const needs = c.slice === 1 ? s.flags.filter((f) => (!signoff || signoff.includes(f)) && !rec.signoffs.some((x) => x.decision === d.id && x.option === s.option && x.flag === f)) : [];
      const canThin = c.slice === 1 && thinOpt && chosen && thinOpt.id !== chosen.id && (chosen.builds_on || thin);
      const sel = ui.sel === d.id;
      const agent = isAgentTime(unit);
      const shippedOpt = d.options.find((o) => o.id === s.option);
      // An answer in own words is priced by an agent after it is written: until then it says so, never a made-up 0.
      const unpriced = Boolean(shippedOpt?.own && !shippedOpt.estimated && !rec.prices[`${d.id}/${shippedOpt.id}`]);
      const cardEst = agent && shippedOpt && !unpriced ? safe(() => R.optionSizing(rec, d, shippedOpt, settings()), null) : null;
      const cardCostText = unpriced ? (estimating() ? 'estimating' : 'not priced') : cardEst ? `${formatOptionSize(cardEst.size)} · ${formatMinutes(cardEst.minutes.n, { exact: true })}` : short(s.cost.n, unit);
      if (sel) el.classList.add('is-sel');
      if (c.slice === 1 && c.cut) el.classList.add('cut');
      if (c.full) el.classList.add('full');
      el.replaceChildren(...[
        h('div.sco-card-h', h('small', d.title), h('span.sco-cost', { title: [cardEst ? `${formatMinutesRange(cardEst.minutes)} · ${formatTokenRange(cardEst.tokens)}` : range(s.cost, unit), s.cost.basis].filter(Boolean).join('. ') }, cardCostText)),
        h('b.sco-name', d.options.find((o) => o.id === s.option)?.name ?? s.option),
        h('div.sco-tags',
          must ? h('span.tag.ink', { title: `The feature cannot work without it. It stays in slice ${sn()}.` }, 'must') : null,
          shippedOpt?.own ? h('span.tag', { title: `Written by ${shippedOpt.by}` }, 'own words') : null,
          shippedOpt?.own && !rec.prices[`${d.id}/${shippedOpt.id}`] ? h(`span.tag${unpriced ? '.ink' : ''}`, { title: unpriced ? 'An agent prices it as it prices an option. Until then it adds nothing to the total.' : 'An agent estimated it from the words, as it prices an option.' }, unpriced ? (estimating() ? 'estimating' : 'not estimated yet') : 'estimate') : null,
          thin && c.slice === 1 ? h('span.tag', `thin for now: ${chosen?.name} waits`) : null,
          c.full ? h('span.tag', `waits for slice ${sn() + 1}. ${thinOpt?.name} ships first`) : null,
          followed ? h('span.tag', 'follows its parent') : null,
          rec.prices[`${d.id}/${s.option}`] ? h('span.tag', { title: rec.prices[`${d.id}/${s.option}`].why }, `priced by ${rec.prices[`${d.id}/${s.option}`].by}`) : null,
          ...needs.map((f) => h('span.tag.ink', `needs ${flagName(f).toLowerCase()} sign-off`)),
          c.cut ? h('span.tag.sco-cuttag', c.cut.action === 'thin' ? `proposed: ship ${thinOpt?.name}` : 'proposed: later') : null),
        c.full ? null : h('div.sco-acts',
          c.slice === 1
            ? h('button.btn.sm', { type: 'button', disabled: must, title: must ? `Must decide: it cannot leave slice ${sn()}` : `Ship it in slice ${sn() + 1} (→)`, onclick: (e) => { e.stopPropagation(); move(d.id, 2); } }, 'Later', icon('arrow'))
            : h('button.btn.sm', { type: 'button', title: `Ship it in slice ${sn()} (←)`, onclick: (e) => { e.stopPropagation(); move(d.id, 1); } }, icon('back'), 'Now'),
          canThin ? h('button.btn.sm', { type: 'button', class: { on: thin }, title: thin ? `Ship ${chosen.name} in slice ${sn()} again (T)` : `Ship ${thinOpt.name} first; ${chosen.name} waits in slice ${sn() + 1} (T)`, onclick: (e) => { e.stopPropagation(); setThin(d.id, !thin); } }, thin ? 'Ship full' : 'Ship thin') : null),
        cardBadge(threads)].filter(Boolean));
      pictures.into(el, c, rec, settings()); // the mock it ships
      el.setAttribute('aria-label', `${d.title}: ${d.options.find((o) => o.id === s.option)?.name}, ${short(s.cost.n, unit)}, slice ${c.slice}${must ? ', must' : ''}`);
      el.onclick = () => select(d.id);
      el.onkeydown = (e) => {
        if (e.target !== el) return;
        if (e.key === 'ArrowRight' && c.slice === 1 && !c.full) { e.preventDefault(); e.stopPropagation(); move(d.id, 2); }
        else if (e.key === 'ArrowLeft' && c.slice === 2 && !c.full) { e.preventDefault(); e.stopPropagation(); move(d.id, 1); }
        else if ((e.key === 't' || e.key === 'T') && canThin) { e.preventDefault(); e.stopPropagation(); setThin(d.id, !thin); }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); el.click(); }
      };
      if (!c.full) el.onpointerdown = (e) => startDrag(e, el, d, c.slice);
    }

    function markSel() {
      for (const el of els.values()) el.classList.toggle('is-sel', el.dataset.d === ui.sel);
    }
    /** A card is picked, or put down: a decision by its id, a line settled by convention by `conv:id`. */
    function select(key) {
      ui.sel = ui.sel === key ? null : key;
      ui.thread = null;
      markSel();
      paintRight();
    }

    // ---------- drag between slices ----------
    function startDrag(e, el, d, from) {
      if (e.button !== 0 || e.target.closest('button, a')) return;
      const x0 = e.clientX, y0 = e.clientY, pid = e.pointerId, isTouch = e.pointerType === 'touch';
      let dragging = false, target = null;
      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        col1.el.classList.remove('drop'); col2.el.classList.remove('drop');
      };
      const dropTarget = (ev) => {
        const hit = [col1, col2].find((c) => {
          const r = c.el.getBoundingClientRect();
          return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top - 40 && ev.clientY <= r.bottom + 40;
        });
        if (hit) return hit;
        const br = board.getBoundingClientRect();
        if (ev.clientY < br.top - 80 || ev.clientY > br.bottom + 80) return null;
        return [col1, col2].find((c) => { const r = c.el.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX <= r.right; }) ?? null;
      };
      const onMove = (ev) => {
        if (ev.pointerId !== pid) return;
        const dx = ev.clientX - x0, dy = ev.clientY - y0;
        if (!dragging) {
          if (isTouch) {
            if (Math.abs(dx) < 8 || Math.abs(dy) > Math.abs(dx) * 1.25) return;
          } else if (Math.hypot(dx, dy) < 5) return;
          dragging = true;
          el.classList.add('dragging');
          el.setPointerCapture?.(pid);
        }
        el.style.transform = `translate(${dx / zoom.level}px, ${dy / zoom.level}px) rotate(${Math.max(-2, Math.min(2, dx / 80))}deg)`;
        target = dropTarget(ev);
        col1.el.classList.toggle('drop', target === col1 && from !== 1);
        col2.el.classList.toggle('drop', target === col2 && from !== 2);
      };
      const onCancel = (ev) => {
        if (ev.pointerId !== pid) return;
        cleanup();
        if (!dragging) return;
        el.classList.remove('dragging');
        el.style.transform = '';
      };
      const onUp = (ev) => {
        if (ev.pointerId !== pid) return;
        cleanup();
        if (!dragging) return;
        el.classList.remove('dragging');
        const to = target === col1 ? 1 : target === col2 ? 2 : from;
        // glide from where it was dropped to where it belongs
        const r = el.getBoundingClientRect();
        el.style.transform = '';
        const r2 = el.getBoundingClientRect();
        el.animate?.([{ transform: `translate(${(r.left - r2.left) / zoom.level}px, ${(r.top - r2.top) / zoom.level}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)' });
        const swallow = (cev) => cev.stopPropagation();
        el.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => el.removeEventListener('click', swallow, { capture: true }), 80);
        if (to !== from) move(d.id, to);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
    }

    // ---------- operations ----------
    function locked(d) {
      if (seat() === 'engineering') return 'Only product moves a card directly.';
      const why = R.locked(record(), d.id, seat());
      return why ? `It cannot move directly: ${why}.` : null;
    }

    async function move(id, to) {
      const d = decisionById(id);
      if (!d) return;
      if (to === 2 && d.must) { toast(`“${d.title}” must be decided in slice ${sn()}. It cannot leave it.`, { quiet: true }); return; }
      const why = locked(d);
      if (why) return proposeCut(d, { slice: to }, why);
      const before = record();
      const rec = await actions.applyOp('setSlice', id, to);
      if (!rec) return;
      const followers = view().decisions.filter((x) => x.id !== id && R.sliceOf(before, x.id) !== R.sliceOf(rec, x.id));
      if (followers.length) toast(`${followers.map((x) => `“${x.title}”`).join(', ')} ${followers.length === 1 ? 'follows' : 'follow'} it to slice ${to}.`);
    }

    async function setThin(id, on) {
      const d = decisionById(id);
      const why = locked(d);
      if (why) return proposeCut(d, { pick: R.thinOption(d)?.id }, why);
      await actions.applyOp('setThin', id, on);
    }

    async function proposeCut(d, cut, why) {
      const open = threadsOfDecision(record(), d.id).find((c) => c.state === 'open');
      let cid = open?.id;
      if (!cid) {
        cid = await compose(actions, { on: { kind: 'scope', ref: d.id }, about: `${why} Propose the change for “${d.title}” as a version for both seats to back.`, kind: 'scope', placeholder: 'Why move it?' });
        if (!cid) return;
      }
      const name = cut.pick ? `Ship ${d.options.find((o) => o.id === cut.pick)?.name} first` : `Move to slice ${cut.slice}`;
      const ok = await actions.applyOp('addVersion', cid, { name, kind: 'cut', decision: d.id, ...cut, why: `Proposed from the ${seatName(seat()).toLowerCase()} seat on Scope.` });
      if (ok) { ui.thread = cid; paintRight(); toast('Proposed as a version. It moves when both seats back it.'); }
    }

    async function applyCut(cuts) {
      for (const c of cuts) {
        const d = decisionById(c.decision);
        const ok = c.action === 'thin' ? await actions.applyOp('setThin', c.decision, true) : await actions.applyOp('setSlice', c.decision, 2);
        if (!ok) { toast(`The cut stopped at “${d?.title ?? c.decision}”.`, { quiet: true }); return; }
      }
      toast(`The cut is applied. Slice ${sn() + 1} holds the rest, already decided.`);
    }

    async function exceptionDialog() {
      const t = view().totals;
      const why = h('textarea.ta', { attrs: { rows: 3, 'aria-label': 'Why', placeholder: 'Why this slice may go over' } });
      const value = await dialog({
        title: 'Grant an exception',
        sub: `Slice ${sn()} is ${long(t.slice1, t.unit)}, ${long(t.over, t.unit)} over the allowance of ${t.allowance}. The exception carries your name and covers up to this much over.`,
        body: h('div.dc-compose', h('div.field', h('label', 'Why'), why)),
        actions: [{ label: 'Cancel' }, { label: 'Grant the exception', primary: true, on: () => { if (!why.value.trim()) throw new Error('Say why.'); return why.value.trim(); } }],
      });
      if (value) actions.applyOp('grantException', value);
    }

    // ---------- left: rules checked, and who did what ----------
    function paintLeft() {
      const v = view();
      const lines = v.ready.filter((l) => ['open', 'allowance', 'signoff', 'comments'].includes(l.id));
      const log = (S().feature?.log ?? []).filter((e) => LOGGED[e.op]).slice(-14).reverse();
      const what = (e) => {
        const d = decisionById(e.args?.decision);
        if (e.op === 'set-slice') return `moved “${d?.title ?? e.args.decision}” to slice ${e.args.slice}${e.args.with?.length ? `, with ${plural(e.args.with.length, 'dependent')}` : ''}`;
        if (e.op === 'set-thin') return `${e.args.thin ? 'shipped' : 'stopped shipping'} “${d?.title ?? e.args.decision}” thin`;
        if (e.op === 'reprice') return `priced “${e.args.scenario ? lineName(e.args.scenario) : d?.options.find((o) => o.id === e.args.option)?.name ?? e.args.option}” at ${long(e.args.n, settings().unit)}: ${e.args.why}`;
        if (e.op === 'sign-off') return `signed off ${flagName(e.args.flag).toLowerCase()} on “${d?.options.find((o) => o.id === e.args.option)?.name ?? e.args.option}”`;
        if (e.op === 'exception') return `granted an exception: ${e.args.why}`;
        if (e.op === 'ask-signoff') return `asked for a ${flagName(e.args.flag).toLowerCase()} sign-off on “${d?.options.find((o) => o.id === e.args.option)?.name ?? e.args.option}”`;
        if (e.op === 'ask-exception') return 'asked for an exception to the slice limit';
        if (e.op === 'restore') return 'restored an earlier point of the log';
        return e.op;
      };
      const ruleDetail = (l) => {
        if (l.pass) return h('small', l.detail);
        if (l.id === 'open') return h('small', layoutReady().why);
        if (l.id === 'comments') {
          const open = sliceOneOpenComments(v.record, v.scenarios[1]);
          if (open.length) {
            return [
              h('small', plural(open.length, 'open comment')),
              h('ul.sco-rule-list', open.map((c) => {
                const about = R.aboutWords(v.record, c);
                return h('li', h('button.sco-rule-cmt', {
                  type: 'button',
                  title: `${c.author} on ${about}: ${c.text}`,
                  onclick: () => { ui.thread = c.id; paintRight(); },
                }, h('span.sco-rule-who', h('b', c.author), ` on ${about}`), h('span.sco-rule-txt', c.text)));
              })),
            ];
          }
        }
        const items = ruleDetailItems(l.detail);
        return items.length > 1 ? h('ul.sco-rule-list', items.map((item) => h('li.sco-rule-item', item))) : h('small', l.detail);
      };
      clear(lbody,
        h('h4', 'Rules checked'),
        h('ul.dc-ready.sco-rules', lines.map((l) => h(`li${l.pass ? '.ok' : ''}`, h('i.dc-st', { data: { s: l.pass ? 'done' : 'open' } }), h('span', h('b', l.label), ruleDetail(l))))),
        h('h4', 'Who did what'),
        log.length ? h('ul.sco-log', log.map((e) => h('li', h('b', e.by), h('span', ` ${what(e)}`), h('small', `${seatName(e.seat)}${e.via ? ' (as lead)' : ''}, ${relTime(e.at)}`)))) : h('p.pane-note', 'Moves, cuts, prices, sign-offs and exceptions show here with who did them and when.'));
    }

    // ---------- right: the proposal, the card, engineering ----------
    function paintRight() {
      const v = view();
      if (!v?.has.decisions) return;
      const keep = right.scrollTop;
      const rec = v.record;
      if (ui.thread) {
        const c = rec.comments.find((x) => x.id === ui.thread);
        if (c) { clear(right, threadSections(tctx, c, look(), { onClose: () => { ui.thread = null; paintRight(); } })); right.scrollTop = keep; return; }
        ui.thread = null;
      }
      const d = ui.sel && decisionById(ui.sel);
      const s = ui.sel && v.scenarios[1].find((x) => x.kind === 'settled' && convKey(x.id) === ui.sel);
      clear(right, d ? cardInspector(d) : s ? conventionInspector(s) : overview());
      right.scrollTop = keep;
    }

    function overview() {
      const v = view();
      const t = v.totals;
      const unit = t.unit;
      const cut = proposal();
      const ex = exceptionFor(t);
      const sigCut = JSON.stringify(cut);
      const showCut = t.over && !ex && ui.ignored !== sigCut;
      let after = null;
      if (Array.isArray(cut) && cut.length) {
        try {
          const r = structuredClone(v.record);
          for (const c of cut) { if (c.action === 'thin') r.thin[c.decision] = true; else r.slice[c.decision] = 2; }
          after = R.totals(r, settings());
        } catch { after = null; }
      }
      const secs = [];
      secs.push(h('div.sec', h('div.sec-k', h('span', 'Scope'), h('span.tag', t.allowance != null ? `allowance ${short(t.allowance, unit)}` : 'no allowance')),
        h('h3', t.over ? `${long(t.over, unit, { about: false })} over${ex ? ', by exception' : ''}` : v.path.some((d) => !v.record.choices[d.id]) ? `Slice ${sn()} fits so far` : `Slice ${sn()} fits`),
        isAgentTime(unit) && t.sizing?.tokens ? h('p.sco-tok-line', `${formatMinutes(t.slice1, { about: true })} · ${formatTokenRange(t.sizing.tokens)} (${formatMinutesRange(t.sizing.minutes)})`) : null,
        h('p', t.over && ex ? `${ex.by} let slice ${sn()} go over: ${ex.why} Cards can still move by hand.`
          : t.over && cut?.stuck ? 'Going over is never a rejection, but here no proposed cut fits.'
            : t.over ? 'Going over produces a proposed cut, never a rejection. Apply it, move cards by hand, change a choice in Decide, or ask engineering for an exception.' : `Cards can still be moved to slice ${sn() + 1} by hand. A card marked must stays in slice ${sn()}.`)));
      secs.push(deeper());
      if (showCut) {
        if (cut?.stuck) {
          const w = stuckWords(v, settings(), seat());
          secs.push(h('div.sec.sco-prop', { style: { '--d': 1 } }, h('h4', w.title),
            h('p', w.why),
            h('p', { style: { marginTop: '8px' } }, w.way),
            h('div.sco-prop-a',
              isEng() ? null : exceptionAsk(true),
              h('button.btn.sm', { type: 'button', onclick: () => frame.go('decide') }, 'Change a choice'))));
        } else if (Array.isArray(cut) && cut.length) {
          secs.push(h('div.sec.sco-prop', { style: { '--d': 1 } }, h('h4', 'Smallest cut that fits'),
            h('ul.sco-cuts', cut.map((c) => {
              const d = decisionById(c.decision);
              const thin = R.thinOption(d);
              return h('li', h('b', d?.title ?? c.decision), h('span', c.action === 'thin' ? `ships “${thin?.name}” for now; “${d.options.find((o) => o.id === v.record.choices[d.id]?.option)?.name}” waits in slice ${sn() + 1}` : `moves to slice ${sn() + 1}, with anything that depends on it`), h('em', `saves ${short(c.saves, unit)}`));
            })),
            after ? h('p.sco-after', `Slice ${sn()} becomes ${num(after.slice1)} of ${long(after.allowance, unit)}. Slice ${sn() + 1} is ${long(after.slice2, unit)}.${after.slice1 + after.slice2 > t.slice1 + t.slice2 ? ` The stand-in adds ${long(Math.round((after.slice1 + after.slice2 - t.slice1 - t.slice2) * 100) / 100, unit)} overall.` : ''}`) : null,
            h('div.sco-prop-a',
              h('button.btn.pri', { type: 'button', onclick: () => applyCut(cut) }, 'Apply the cut', h('kbd', `${modKey()} ⏎`)),
              h('button.btn.quiet', { type: 'button', onclick: () => { ui.ignored = sigCut; paint(false); } }, 'Ignore')),
            isEng() ? null : exceptionAsk(false)));
        }
      } else if (t.over && !ex && ui.ignored === sigCut) {
        secs.push(h('div.sec', { style: { '--d': 1 } }, h('p', 'You set the proposed cut aside.'), h('button.lk', { type: 'button', onclick: () => { ui.ignored = null; paint(false); } }, 'Show it again')));
      }
      secs.push(engineering(t, ex, showCut));
      secs.push(h('div.sec', { style: { '--d': 4 } }, h('h4', 'Keys'), h('ul.kv', h('li', h('b', '← →'), ' on a card: Now or Later'), h('li', h('b', 'T'), ' on a card: ship thin or full'), h('li', h('b', `${modKey()} ⏎`), ' applies the proposed cut'), h('li', h('b', 'C'), ' comments on a card'), h('li', 'Or drag a card between the slices.'))));
      const go = layoutReady();
      if (go.ok) secs.push(h('div.sec-act', h('button.btn.pri.wide', { type: 'button', onclick: () => frame.go('layout') }, 'Lay it out on every device', icon('arrow'))));
      else if (!t.over) secs.push(h('div.sec', h('p.dc-note', go.why)));
      return secs;
    }

    /**
     * Optional: an agent reads the code and estimates the slice for the number of agents chosen here. Projects with code
     * only, before hand-off; after it, the last estimate stays to read.
     */
    function deeper() {
      if (!S().project?.canExplore) return null;
      const rec = view().record;
      const last = (rec.deeperEstimates ?? []).filter((e) => e.slice === R.sliceNumber(rec)).at(-1);
      if (rec.handoff && !last) return null;
      const running = S().job?.state === 'running' && S().job.stage === 'deeper';
      const count = h('input.in.sco-agents', {
        type: 'number', min: '1', max: String(R.DEEPER_MAX_AGENTS), step: '1', data: { k: 'deeper-agents' },
        value: String(ui.agents ?? last?.agents ?? settings().playbook?.inflight ?? 1), attrs: { 'aria-label': 'Number of agents' },
        oninput: (e) => { ui.agents = e.target.value; },
      });
      async function run() {
        try {
          if (jobId(await api.deeper(frame.projectId, frame.featureId, Number(count.value)))) toast('Reading the code. The deeper estimate lands here.');
        } catch (error) {
          toast(error.message, { quiet: error.refused });
        }
      }
      return h('div.sec', { style: { '--d': 1 }, data: { k: 'deeper' } },
        h('h4', 'Deeper estimate'),
        last ? h('p.sco-tok-line', `${formatMinutes(last.minutes.n, { about: true })} of agent time · ${formatTokenRange(last.tokens)} (${formatMinutesRange(last.minutes)})`) : null,
        last?.wall ? h('p.sco-tok-line', `with ${plural(last.agents, 'agent')} ≈ ${formatMinutes(last.wall.n)} (${formatMinutesRange(last.wall)})`) : null,
        h('p', last ? last.basis : 'Optional. An agent reads the code and estimates time and tokens for the number of agents you choose.'),
        last?.evidence?.length ? disclosure({
          key: 'deeper-evidence', summary: `From ${plural(last.evidence.length, 'file')}`, open: Boolean(ui.evidence), onToggle: (open) => { ui.evidence = open; },
          body: h('ul.kv', last.evidence.map((e) => h('li', h('b.mono', e.file), ` ${e.why}`))),
        }) : null,
        rec.handoff ? h('p.dc-note', 'Handed off: the estimate is kept beside what the slice takes.') : h('div.sco-deeper',
          h('label', h('span', 'Number of agents'), count),
          h('button.btn.sm', { type: 'button', disabled: running, onclick: run }, running ? 'Estimating' : last ? 'Run again' : 'Run deeper estimate')));
    }

    /** What is engineering's here: sign-offs, prices, exceptions. Product sees the same, as waiting. */
    function engineering(t, ex, asking) {
      const v = view();
      const rec = v.record;
      const unit = t.unit;
      const signoff = settings().playbook?.signoff;
      const flagged = v.scenarios[1].filter((s) => s.kind !== 'settled').flatMap((s) => s.flags.filter((f) => !signoff || signoff.includes(f)).map((f) => ({ s, f, done: rec.signoffs.find((x) => x.decision === s.id && x.option === s.option && x.flag === f) })));
      const prices = Object.entries(rec.prices);
      const eng = isEng();
      return h('div.sec', { style: { '--d': 2 } },
        h('h4', eng ? 'Yours to sign and price' : 'Engineering’s part'),
        flagged.length ? h('ul.dc-signs', flagged.map(({ s, f, done }) => {
          const name = decisionById(s.id)?.options.find((o) => o.id === s.option)?.name;
          const asked = H.pendingSignoff(rec, s.id, s.option, f);
          const waits = eng ? (asked ? `${asked.by} asked for it, ${relTime(asked.at)}` : 'Needs your sign-off before hand-off') : asked ? `Needs ${engineerName(S())}. Requested` : 'Waiting on engineering';
          return h('li', h('i.dc-st', { data: { s: done ? 'done' : 'open' } }), h('span', h('b', `${flagName(f)}: ${name}`), h('small', done ? `Signed off by ${done.by}, ${relTime(done.at)}` : waits)),
            done ? null : eng ? h('button.btn.sm', { type: 'button', onclick: () => actions.applyOp('signOff', s.id, s.option, f) }, 'Sign off')
              : seat() === 'product' && !asked ? signoffButton(actions, S, s.id, s.option, f) : null);
        })) : h('p', `Nothing in slice ${sn()} needs a sign-off. A flagged option in slice ${sn() + 1} needs none yet.`),
        prices.length ? h('ul.sco-prices', prices.map(([k, p]) => h('li', h('b', `${pricedName(k)}: ${long(p.n, unit)}`), h('small', `${p.by}, ${relTime(p.at)}: ${p.why}`)))) : null,
        R.sliceExceptions(rec).length ? h('ul.sco-prices', R.sliceExceptions(rec).map((x) => h('li', h('b', `Exception${x.over != null ? ` for up to ${long(x.over, unit)} over` : ''}`), h('small', `${x.by}, ${relTime(x.at)}: ${x.why}`)))) : null,
        eng && t.over && !ex && H.pendingException(rec) ? h('p.dc-note.sco-asked', `${H.pendingException(rec).by} asked for an exception, ${relTime(H.pendingException(rec).at)}.`) : null,
        t.over && !ex ? (eng
          ? h('button.btn.sm', { type: 'button', style: { marginTop: '10px' }, onclick: exceptionDialog }, `Grant an exception for ${long(t.slice1, unit)}`)
          : [h('p.dc-note', 'Only engineering can let a slice go over, by exception with a reason.'), asking ? null : exceptionAsk(false)]) : null,
        eng ? h('p.dc-note', 'Select a card to correct its price.') : null);
    }

    /** Product's way to ask: a button where nothing else can be done, a link beside a proposed cut. */
    function exceptionAsk(main) {
      if (seat() !== 'product' || record().handoff) return null;
      const asked = H.pendingException(record());
      const ask = () => askException(actions, S);
      if (main) return h('button.btn.pri', { type: 'button', data: { k: 'sco-ask' }, disabled: Boolean(asked), onclick: ask }, asked ? 'Exception requested' : 'Ask engineering for an exception');
      return asked ? h('p.dc-note.sco-asked', `Exception requested from ${engineerName(S())}`)
        : h('p.sco-ask', h('button.lk', { type: 'button', data: { k: 'sco-ask' }, onclick: ask }, 'Ask engineering for an exception'));
    }

    /** What a kept price is for: an option's key is "decision/option", a line settled by convention is its id alone. */
    function pricedName(key) {
      if (!key.includes('/')) return lineName(key);
      const [di, oi] = key.split('/');
      return decisionById(di)?.options.find((o) => o.id === oi)?.name ?? oi;
    }
    function lineName(id) {
      return record()?.stage.decisions?.settled?.find((l) => l.id === id)?.text ?? id;
    }

    /** A card settled by convention: it never moves, but engineering prices it like any other. */
    function conventionInspector(s) {
      const rec = view().record;
      const unit = settings().unit ?? 'days';
      const priced = rec.prices[s.id];
      const title = lineName(s.id);
      const threads = threadsOn(rec, 'decision', s.id);
      return [
        h('div.sec', h('div.sec-k', h('span', `By convention, slice ${sn()}`), h('button.lk', { type: 'button', onclick: () => select(ui.sel) }, 'Close')),
          h('h3', title),
          h('pre.gkb.dc-gwt', h('b', 'Given '), s.given, '\n', h('b', 'When  '), s.when, '\n', h('b', 'Then  '), s.then),
          h('p', `Nobody decides it, and it never moves between slices. Source: ${sourceWords(rec, s.source)}`)),
        h('div.sec', { style: { '--d': 1 } }, h('h4', 'Price'),
          h('ul.sco-ships', h('li', h('b', long(s.cost.n, unit)), h('em', range(s.cost, unit)), priced ? null : h('small', s.cost.basis))),
          h('p', priced ? `Corrected by ${priced.by}: ${priced.why}` : 'Estimated by the agent.'),
          isEng() ? h('button.btn.sm', { type: 'button', data: { k: 'sco-reprice-line' }, style: { marginTop: '8px' }, onclick: () => repriceDialog(actions, { id: s.id, title }, null, s.cost, unit) }, 'Correct the price') : null),
        h('div.sec', { style: { '--d': 2 } }, h('h4', threads.length ? `Comments (${openOnes(threads).length} open)` : 'Comments'),
          threads.length ? h('div.dc-tl', threads.map((c) => h('button.dc-tli', { type: 'button', onclick: () => { ui.thread = c.id; paintRight(); } }, h('b', c.text), h('span', `${c.author} · ${stateWord(c).toLowerCase()}`)))) : h('p', 'None. Disagree to open one.'),
          h('button.btn.sm', { type: 'button', style: { marginTop: '10px' }, onclick: async () => { const id = await compose(actions, { on: { kind: 'decision', ref: s.id }, about: title, kind: 'requirement' }); if (id) { ui.thread = id; paintRight(); } } }, icon('plus'), 'Disagree')),
      ];
    }

    const estimating = () => S().job?.state === 'running' && S().job.stage === 'estimate';
    const unpricedOwn = (d, o) => Boolean(o?.own && !o.estimated && !view().record.prices[`${d.id}/${o.id}`]);
    async function estimateNow() {
      try {
        if (jobId(await api.estimate(frame.projectId, frame.featureId))) toast('Estimating. The price lands on the card.');
      } catch (error) {
        toast(error.message, { quiet: error.refused });
      }
    }

    function cardInspector(d) {
      const v = view();
      const rec = v.record;
      const unit = settings().unit ?? 'days';
      const slice = R.sliceOf(rec, d.id);
      const thin = Boolean(rec.thin[d.id]);
      const chosen = d.options.find((o) => o.id === rec.choices[d.id]?.option);
      const thinOpt = R.thinOption(d);
      const ships = thin ? thinOpt : chosen;
      const cost = (o) => v.options.get(d.id)?.find((x) => x.option.id === o?.id)?.cost ?? o?.cost;
      const threads = threadsOfDecision(rec, d.id);
      const why = locked(d);
      if (!chosen) {
        return [h('div.sec', h('div.sec-k', h('span', 'Card'), h('button.lk', { type: 'button', onclick: () => { ui.sel = null; markSel(); paintRight(); } }, 'Close')), h('h3', d.title), h('p', 'Not decided yet. It counts once it is chosen.')),
          h('div.sec-act', h('button.btn.pri.wide', { type: 'button', onclick: () => frame.go('decide') }, 'Decide it'))];
      }
      return [
        h('div.sec', h('div.sec-k', h('span', `Slice ${slice}${thin ? ', thin for now' : ''}`), h('button.lk', { type: 'button', onclick: () => { ui.sel = null; markSel(); paintRight(); } }, 'Close')),
          h('h3', d.title),
          h('pre.gkb.dc-gwt', h('b', 'Given '), safe(() => R.given(rec, d), d.given), '\n', h('b', 'When  '), d.when, '\n', h('b', 'Then  '), ships?.then ?? '')),
        h('div.sec', { style: { '--d': 1 } }, h('h4', thin ? 'Ships now, and what waits' : 'Ships'),
          h('ul.sco-ships',
            (() => {
              const agent = isAgentTime(unit);
              const shipEst = agent && ships ? safe(() => R.optionSizing(rec, d, ships, settings()), null) : null;
              const chosenEst = agent && thin && chosen ? safe(() => R.optionSizing(rec, d, chosen, settings()), null) : null;
              return [
                unpricedOwn(d, ships)
                  ? h('li', h('b', ships.name), h('em', estimating() ? 'estimating' : 'not priced'), h('small', estimating() ? 'An agent is estimating it from the words now.' : 'Not estimated yet. It adds nothing to the total until it is.'))
                  : h('li', h('b', ships?.name), h('em', shipEst ? `${formatOptionSize(shipEst.size)} · ${formatMinutes(shipEst.minutes.n, { exact: true })}` : short(cost(ships)?.n, unit)), h('small', [shipEst ? formatTokenRange(shipEst.tokens) : null, ships?.own ? 'an estimate from the words' : null, cost(ships)?.basis].filter(Boolean).join(' · '))),
                thin ? h('li.wait', h('b', `${chosen.name}, in slice ${sn() + 1}`), h('em', chosenEst ? `${formatOptionSize(chosenEst.size)} · ${formatMinutes(chosenEst.minutes.n, { exact: true })}` : short(cost(chosen)?.n, unit)), h('small', 'Built on the thin one later.')) : null,
              ];
            })()),
          d.must ? h('p', `Must decide: it stays in slice ${sn()}.`) : null,
          unpricedOwn(d, ships) && !estimating() ? h('button.btn.sm', { type: 'button', style: { marginTop: '8px' }, onclick: estimateNow }, 'Estimate now') : null),
        h('div.sec', { style: { '--d': 2 } }, h('h4', 'Move it'),
          why ? h('p.dc-note', `${why} A move goes in as a version on its comment.`) : null,
          h('div.sco-mv',
            slice === 1 ? h('button.btn.sm', { type: 'button', disabled: d.must, onclick: () => move(d.id, 2) }, 'Later', icon('arrow')) : h('button.btn.sm', { type: 'button', onclick: () => move(d.id, 1) }, icon('back'), 'Now'),
            slice === 1 && thinOpt && thinOpt.id !== chosen.id ? h('button.btn.sm', { type: 'button', class: { on: thin }, onclick: () => setThin(d.id, !thin) }, thin ? `Ship ${chosen.name}` : `Ship ${thinOpt.name} first`) : null,
            h('button.btn.sm.quiet', { type: 'button', onclick: () => frame.go('decide') }, 'Change the choice'))),
        isEng() ? h('div.sec', { style: { '--d': 3 } }, h('h4', 'Price'),
          h('p', rec.prices[`${d.id}/${ships.id}`] ? `Corrected by ${rec.prices[`${d.id}/${ships.id}`].by}: ${rec.prices[`${d.id}/${ships.id}`].why}` : ships.own ? 'Product answered in their own words; an agent estimated the cost from them.' : 'Estimated by the agent.'),
          h('button.btn.sm', { type: 'button', style: { marginTop: '8px' }, onclick: () => repriceDialog(actions, d, ships, cost(ships), unit) }, ships.own ? 'Correct the estimate' : `Correct the price of ${ships.name}`)) : null,
        h('div.sec', { style: { '--d': 4 } }, h('h4', threads.length ? `Comments (${openOnes(threads).length} open)` : 'Comments'),
          threads.length ? h('div.dc-tl', threads.map((c) => h('button.dc-tli', { type: 'button', onclick: () => { ui.thread = c.id; paintRight(); } }, h('b', c.text), h('span', `${c.author} · ${stateWord(c).toLowerCase()}`)))) : h('p', 'None.'),
          h('button.btn.sm', { type: 'button', style: { marginTop: '10px' }, onclick: async () => { const id = await compose(actions, { on: { kind: 'scope', ref: d.id }, about: d.title, kind: 'scope' }); if (id) { ui.thread = id; paintRight(); } } }, icon('plus'), 'Comment')),
      ];
    }

    // ---------- keys and the store ----------
    frame.onCleanup(keys('mod+Enter', () => {
      const cut = proposal();
      if (Array.isArray(cut) && cut.length && !exceptionFor(view().totals)) applyCut(cut);
      else if (layoutReady().ok) frame.go('layout');
    }, { inFields: false }));
    frame.onCleanup(keys('Escape', () => {
      if (ctx.drawer.isOpen) { ctx.drawer.close(); return; }
      if (document.querySelector('.shell.left-open')) { frame.closeLeft(); return; }
      if (ui.thread) { ui.thread = null; paintRight(); return; }
      if (ui.sel) { ui.sel = null; markSel(); paintRight(); }
    }, { inFields: true }));

    let first = true;
    state.select((s) => [s.view, s.me, s.project], () => { paint(!first); first = false; });
    state.select((s) => s.feature?.log, () => { if (view()?.has.decisions) paintLeft(); }, { now: false });
  },
};

const num = (n) => String(Math.round(Number(n) * 100) / 100);
const convKey = (id) => `conv:${id}`;
const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
