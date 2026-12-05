import { branchBoard } from '/core/branches.js';
import { sliceNumber, subjectWords } from '/core/record.js';
import { drawnIn, frameEl, markers, orth, underFor } from './decide/draw.js';
import { threadSections } from './decide/threads.js';
import { COMMENT_KIND, long, short, VERSION_KIND } from './decide/words.js';
import { clear, h, icon, initials, keys, plural, reducedMotion, seatName, toast } from './ui.js';

const steps = { decide: 'Decide', scope: 'Scope', layout: 'Layout', spec: 'Spec', backlog: 'Backlog' };
const seats = ['product', 'engineering'];
const cardWidth = 212;
const gap = 32;
const rowHeight = 88;
const avatar = (name, filled) => h('i.av', { class: { f: filled }, title: name, attrs: { 'aria-hidden': 'true' } }, initials(name));
const lanesBacked = ({ comment, version }) => seats.filter((seat) => comment.backing[seat] === version.id);
const cell = (row, col) => ({ gridRow: String(row), gridColumn: String(col) });
const headStats = (stats) => `${plural(stats.orders, 'work order')}, ${long(stats.duration, stats.unit)} end to end`;

/** The board sits over the center and inspector so the step it came from keeps its state. */
export function mountBranches(shell, { state, actions, frame, closeDrawer }) {
  let step, data, selected, thread, offEscape;
  let busy = false;
  const btn = h('button.btn.sm.br-toggle', { type: 'button', hidden: true, title: 'Branches (B)', ariaLabel: 'Branches', ariaExpanded: 'false', onclick: toggle },
    icon('brand'), h('span.br-label', 'Branches'), h('span.br-count', { hidden: true, attrs: { 'aria-hidden': 'true' } }));
  const count = btn.querySelector('.br-count');
  const canvas = h('main.center.br-center', { hidden: true, ariaLabel: 'Branches board' });
  const scroll = h('div.canvas.br-scroll', { tabIndex: 0, ariaLabel: 'Compare branches' });
  const inspector = h('aside.right.br-inspector', { hidden: true, ariaLabel: 'Branch details' });
  canvas.append(scroll);
  shell.append(canvas, inspector);

  function close(restoreFocus = false) {
    if (canvas.hidden) return;
    offEscape?.();
    selected = thread = data = null;
    canvas.hidden = inspector.hidden = true;
    shell.classList.remove('br-open');
    btn.setAttribute('aria-expanded', 'false');
    clear(scroll);
    clear(inspector);
    if (restoreFocus && !btn.hidden) btn.focus({ preventScroll: true });
  }

  function toggle() {
    if (!canvas.hidden) { close(true); return; }
    if (btn.hidden) return;
    closeDrawer();
    btn.setAttribute('aria-expanded', 'true');
    canvas.hidden = inspector.hidden = false;
    shell.classList.add('br-open');
    offEscape = keys('Escape', () => {
      if (shell.classList.contains('left-open')) frame.closeLeft();
      else if (thread) showThread(null);
      else if (selected) selectColumn(null);
      else close(true);
    });
    refresh();
    scroll.focus({ preventScroll: true });
  }

  function syncButton() {
    const { feature } = state.get();
    btn.hidden = !steps[step] || !feature?.record?.stage.decisions;
    if (btn.hidden) close();
    const n = feature?.record?.comments.filter((c) => c.state === 'open').length ?? 0;
    count.textContent = n;
    count.hidden = !n;
    btn.title = n ? `Branches (B) · ${plural(n, 'open comment')}` : 'Branches (B)';
  }

  function selectColumn(key, { focus = false } = {}) {
    selected = selected === key ? null : key;
    thread = null;
    paintBoard();
    paintInspector();
    if (focus) [...scroll.querySelectorAll('.br-head')].find((el) => el.dataset.key === (selected ?? 'main'))?.focus({ preventScroll: true });
  }

  function showThread(id) {
    thread = id;
    paintInspector();
    inspector.querySelector('button')?.focus({ preventScroll: true });
  }

  function refresh() {
    const { feature, project } = state.get();
    const previous = data;
    data = branchBoard(feature.record, project?.settings);
    if (!data.versions.some((col) => col.key === selected)) selected = null;
    if (!feature.record.comments.some((c) => c.id === thread)) thread = null;
    const focusKey = document.activeElement?.closest('.br-head')?.dataset.key;
    paintBoard();
    paintInspector();
    if (focusKey) {
      const headers = [...scroll.querySelectorAll('.br-head')];
      (headers.find((el) => el.dataset.key === focusKey) ?? headers[0])?.focus({ preventScroll: true });
    }
    if (previous && !reducedMotion()) animateMerge(previous, feature.record);
  }

  function animateMerge(previous, record) {
    const i = previous.versions.findIndex(({ comment, version }) => record.comments.some((c) =>
      c.id === comment.id && c.state === 'settled' && c.outcome === version.id));
    if (i < 0) return;
    const changes = previous.versions[i].changes;
    for (const card of scroll.querySelectorAll('.br-card[data-main]')) {
      if (!changes?.get(card.dataset.main)) continue;
      card.animate([{ transform: `translateX(${(i + 1) * (cardWidth + gap)}px)`, opacity: .45 },
        { transform: 'none', opacity: 1 }], { duration: 440, easing: 'ease-out' });
    }
  }

  function paintBoard() {
    const { main, versions, rows, open } = data;
    const settings = state.get().project?.settings;
    const columns = [main, ...versions];
    const span = Math.max(1, (main.stats.allowance ?? 0) * 1.3, ...columns.map((column) => column.stats?.slice1 ?? 0));
    const grid = h('div.br-grid', { style: {
      '--br-card-width': `${cardWidth}px`, '--br-gap': `${gap}px`, '--br-row': `${rowHeight}px`, '--br-columns': String(Math.max(2, columns.length)),
    } });
    const offsets = new Map(rows.map((d, i) => [d.id, i + 2]));
    rows.forEach((d, i) => grid.append(h('div.br-row-label', { style: cell(i + 2, 1) }, d.title)));

    columns.forEach((col, i) => {
      const x = i + 2;
      const isMain = i === 0;
      const active = selected === col.key;
      const fork = isMain ? 2 : offsets.get(col.version.decision);
      const decision = rows.find((d) => d.id === col.version?.decision);
      const title = isMain ? 'Main' : col.version.name;
      grid.append(h('div.br-lane', { class: { on: active }, style: { gridColumn: String(x), gridRow: `1 / ${Math.max(3, rows.length + 2)}` } }));
      grid.append(h('button.br-head', { type: 'button', data: { key: col.key ?? 'main' }, style: cell(1, x),
        ariaLabel: title, ariaPressed: String(isMain ? !selected : active), onclick: () => selectColumn(col.key ?? null, { focus: true }) },
      h('span.br-lane-label', isMain ? 'Main · agreed so far' : `${COMMENT_KIND[col.comment.kind] ?? col.comment.kind} on ${decision?.title ?? col.version.decision}`),
      h('span.br-by', isMain ? 'What ships with the current choices' : [avatar(col.version.author, true), h('span', col.version.author === 'agent' ? 'Drafted by an agent' : col.version.author)]),
      h('strong.br-title', isMain ? main.record.title : title),
      col.stats ? metrics(col.stats, span) : h('span.br-unavailable', 'Cannot be applied'),
      h('span.br-by', isMain ? open.length ? plural(open.length, 'open comment') : 'Nothing open' : backingLabel(col))));

      if (!isMain && fork !== undefined) grid.append(connector(fork, i, selected ? active ? 'on' : 'muted' : ''));
      for (const [id, row] of offsets) {
        if (!isMain && (col.error || fork === undefined || row < fork)) continue;
        const kind = col.changes?.get(id);
        const step = col.steps.get(id);
        const ghost = isMain ? !step && 'Not on this path' : !kind ? 'Same as main' : !step && 'Drops out';
        const title = (step?.decision ?? main.steps.get(id)?.decision ?? rows[row - 2]).title;
        grid.append(h('div.br-slot', { style: cell(row, x), onclick: () => selectColumn(col.key ?? null) },
          ghost ? h('div.br-card.br-ghost', h('small', title), h('strong', ghost))
            : stepCard(step, col.record, settings, kind, active, isMain ? id : null)));
      }
    });

    if (!versions.length) grid.append(h('p.br-empty', { style: { ...cell(2, 3), gridRow: '2 / span 2' } },
      open.length ? 'No versions yet. Open a comment to ask the agent to draft one.' : 'No versions yet. Comment on a decision to ask the agent to draft one.'));
    clear(scroll, grid);
  }

  function paintInspector() {
    const s = state.get();
    const record = s.feature.record;
    const comment = record.comments.find((c) => c.id === thread);
    if (comment) {
      const view = s.view;
      const look = {
        decision: (id) => view.decisions.find((d) => d.id === id), fact: (id) => view.facts.find((f) => f.id === id),
        settled: (id) => record.stage.decisions?.settled.find((line) => line.id === id), unit: data.main.stats.unit, kits: s.kits,
      };
      clear(inspector, threadSections({ state, actions, frame, repaint: () => { if (thread && !canvas.hidden) paintInspector(); } }, comment, look, { onClose: () => showThread(null) }));
    } else {
      const col = data.versions.find((c) => c.key === selected);
      clear(inspector, col ? versionDetails(col, data, s.me?.seat, busy, back, showThread, () => selectColumn(null))
        : overview(data, steps[step], showThread, () => close(true)));
    }
    inspector.scrollTop = 0;
  }

  async function back(col, alreadyBacked) {
    if (busy) return;
    busy = true;
    paintInspector();
    const { comment, version } = col;
    try {
      const record = alreadyBacked ? state.get().feature.record : await actions.applyOp('back', comment.id, version.id);
      const c = record?.comments.find((item) => item.id === comment.id);
      const current = state.get();
      if (current.project?.id !== frame.projectId || current.feature?.id !== frame.featureId) return;
      if (c?.state === 'open' && seats.every((seat) => c.backing[seat] === version.id)) {
        const merged = await actions.applyOp('settle', comment.id);
        if (merged) {
          toast(`${version.name} is now main.`, { quiet: true });
          if (!canvas.hidden) scroll.querySelector('.br-head')?.focus({ preventScroll: true });
        }
      }
    } finally {
      busy = false;
      if (!canvas.hidden) paintInspector();
    }
  }

  const off = state.select((s) => [s.feature?.record, s.project?.settings, s.me?.seat], () => {
    syncButton();
    if (!canvas.hidden) refresh();
  });
  let offB;
  // Keep the covered step's shortcuts from acting on hidden controls. Native button keys still work.
  const coveredKeys = (event) => {
    if (!canvas.hidden && ['Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'c', 'e', 'r', '0', '+', '=', '-'].includes(event.key)) event.stopPropagation();
  };
  shell.addEventListener('keydown', coveredKeys);
  return {
    button: btn,
    close() { close(); },
    step(id) { close(); step = id; syncButton(); offB?.(); offB = steps[id] ? keys('b', toggle) : null; },
    unmount() { close(); off(); offB?.(); shell.removeEventListener('keydown', coveredKeys); },
  };
}

function metrics(stats, span) {
  const { slice1, allowance, unit, over } = stats;
  const pct = (n) => `${n / span * 100}%`;
  return [
    h('span.br-size', h('b', slice1), allowance === null ? ` ${unit}` : ` of ${long(allowance, unit)}`),
    h('span.br-meter', { style: { '--br-fill': pct(slice1), '--br-cap': allowance === null ? null : pct(allowance) }, class: { over: Boolean(over) }, attrs: { 'aria-hidden': 'true' } },
      allowance === null ? null : h('i')),
    h('span.br-estimate', headStats(stats)),
  ];
}

function backingLabel(col) {
  const backed = lanesBacked(col);
  return [backed.map((seat) => avatar(col.comment.backedBy?.[seat] ?? seatName(seat), seat === 'product')),
    backed.length === 2 ? 'Ready to settle' : backed.length ? `Needs ${seats.find((seat) => !backed.includes(seat))}` : 'Nobody backs it yet'];
}

function connector(row, i, cls) {
  const width = i * (cardWidth + gap);
  const end = width - cardWidth / 2;
  const prefix = `br-wire-${i}`;
  return h('svg.br-wire', { viewBox: `0 0 ${width} ${rowHeight}`, width, height: rowHeight, class: cls,
    style: { gridRow: String(row), gridColumn: '3 / -1', marginLeft: `-${gap}px` }, attrs: { 'aria-hidden': 'true' } },
  markers(prefix), h('path', { d: orth([[0, 49], [gap / 2, 49], [gap / 2, 4], [end, 4], [end, 11]], 5),
    attrs: { 'marker-end': `url(#${prefix}-${cls === 'muted' ? 'g' : 'h'})` } }));
}

const changeLabels = { added: 'New step', reopened: 'Needs a new choice', given: 'Given changes', cost: 'Cost changes' };

function stepCard(step, record, settings, change, active, main) {
  const { decision, option, slice1, slice2 } = step;
  const unit = settings?.unit;
  const { target, state } = drawnIn(decision, settings, record);
  const thumb = option?.wire ? frameEl(target, state, option.wire, { height: 59, maxWidth: 36, under: underFor(record, option.wire.over, { target, state }, settings) }) : icon('doc');
  return h('div.br-card.br-solid', { class: { on: active }, data: { main } },
    h('span.br-thumb', { attrs: { 'aria-hidden': 'true' } }, thumb),
    h('div.br-card-copy', h('small', decision.title), h('strong', option?.name ?? 'Needs a choice'),
      h('div.br-tags', slice1 ? h('span.tag', short(slice1.cost.n, unit)) : slice2 ? h('span.tag', `Slice ${sliceNumber(record) + 1}`) : null,
        slice1 && slice2 ? h('span.tag', 'For now') : null, changeLabels[change] ? h('span.tag', changeLabels[change]) : null)));
}

const action = (label, onclick, props = {}) => h('button.btn.pri.wide', { type: 'button', onclick, ...props }, label);
const section = (...content) => h('div.sec', content);

function commentLink(record, comment, openThread) {
  return h('button.br-comment', { type: 'button', onclick: () => openThread(comment.id) },
    avatar(comment.author, comment.seat === 'product'), h('b', comment.author),
    h('small', `${COMMENT_KIND[comment.kind] ?? comment.kind} on ${subjectWords(record, comment.on.kind, comment.on.ref)}`),
    h('span', comment.text));
}

function overview({ main, versions, open }, step, openThread, close) {
  const { record } = main;
  const settled = record.comments.filter((c) => c.state === 'settled');
  return [section(h('div.sec-k', 'Branches', h('span.tag', `${open.length} open`)),
    h('h3', versions.length ? `Main and ${plural(versions.length, 'version')}` : 'One version of this feature'),
    h('p', 'Main shows the current choices. Each version shows what changes if product and engineering both back it.')),
  section(h('h4', 'Open comments'), open.length ? open.map((c) => commentLink(record, c, openThread)) : h('p', 'Nothing open.')),
  settled.length ? section(h('h4', `Settled (${settled.length})`), settled.map((c) => commentLink(record, c, openThread))) : null,
  section(h('h4', 'How to read it'), h('ul.br-legend',
    ['Where a version leaves main', 'A step that version changes', 'Same as main'].map((label) => h('li', h('i'), label)))),
  section(action(['Back to ', step, h('kbd', 'B')], close))];
}

function changeWords(kind, before, after, n) {
  if (kind === 'dropped') return ' drops out.';
  if (kind === 'reopened') return ' needs a new choice.';
  if (kind === 'added' || kind === 'choice') return after.option ? ` uses “${after.option.name}”.` : ' is a new step and needs a choice.';
  if (kind === 'slice') return !after.slice1 ? ` waits in slice ${n + 1}.` : after.slice2 ? ` ships as “${after.option.name}” in slice ${n}, with the fuller option in slice ${n + 1}.` : ` ships in full in slice ${n}.`;
  if (kind === 'given') return ` has a revised Given. ${before.given === after.given ? after.slice2.given : after.given}`;
  return ' has a revised estimate.';
}

function versionDetails(col, { main, rows }, seat, busy, back, openThread, all) {
  const { version, comment, stats } = col;
  const backed = lanesBacked(col);
  const matching = backed.length === 2;
  const canBack = seats.includes(seat) && !col.error;
  const size = (value) => long(value, main.stats.unit);
  const changes = rows.filter((d) => col.changes?.get(d.id));
  const n = sliceNumber(main.record);
  const author = version.author === 'agent' ? 'Drafted by an agent' : `Version by ${version.author}`;
  return [section(h('div.sec-k', author, h('span.tag', VERSION_KIND[version.kind] ?? version.kind)), h('h3', version.name), version.why ? h('p', version.why) : null),
    section(h('h4', 'The comment it answers'), commentLink(main.record, comment, openThread)),
    section(h('h4', 'What changes if this wins'), col.error ? h('p', col.error) : [
      changes.length ? h('ul.br-changes', changes.map(({ id, title }) => h('li', h('b', title), changeWords(col.changes.get(id), main.steps.get(id), col.steps.get(id), n)))) : h('p', 'The choices and slices stay as they are.'),
      h('p', `Slice ${n} goes from ${main.stats.slice1} to ${size(stats.slice1)}${stats.allowance === null ? '' : ` against an allowance of ${size(stats.allowance)}`}.${stats.over ? ` That's ${size(stats.over)} over.` : ''}`),
      h('p', `Slice ${n + 1} goes from ${main.stats.slice2} to ${size(stats.slice2)}.`), h('p', `The scenario costs give an estimate of ${headStats(stats)}.`),
    ]),
    section(h('h4', 'Who backs it'), h('ul.lr', seats.map((s) => {
      const other = comment.backing[s];
      const name = comment.backedBy?.[s] ?? seatName(s);
      return h('li', h('b', seatName(s)), h('span', other === version.id ? `${name} backs it` : other === 'keep' ? `${name} backs keeping Main` : other ? `${name} backs another version` : 'Has not backed an outcome'));
    }))),
    section(canBack ? action(matching ? 'Settle version' : backed.includes(seat) ? `Waiting for ${seats.find((s) => s !== seat)}` : 'Back this version',
      () => back(col, matching), { disabled: busy || !matching && backed.includes(seat) }) : !seats.includes(seat) ? h('p', 'Switch to product or engineering to back a version.') : null,
    h('div.br-links', h('button.lk', { type: 'button', onclick: () => openThread(comment.id) }, 'Open the comment'), h('button.lk', { type: 'button', onclick: all }, 'All branches')))];
}
