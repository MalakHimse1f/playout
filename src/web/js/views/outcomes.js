// Outcomes page (SPEC.md 7.7, 7.9, 12.1; prototype lines 2593-2613 & 2208-2211).
// Shows everything Playout knows about this project's slices, clearly separated from what needs
// a tracker or source control.

import { formatSpend, shortAmount } from '/core/outcomes.js';
import { api } from '../api.js';
import { peopleList, seatControl, skeleton, stateBlock, topBar } from '../chrome.js';
import { actions, getState } from '../state.js';
import { clear, h, plural, relTime } from '../ui.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...children) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
  el.append(...children);
  return el;
};

function outcomeLabel(row) {
  if (row.accepted) return row.sendBacks ? `Accepted (${plural(row.sendBacks, 'send-back')})` : 'Accepted first time';
  if (row.released) return 'Released';
  if (row.handedOff) return `Handed off ${row.handedOffAt ? relTime(row.handedOffAt) : ''}`.trim();
  if (row.sendBacks) return `Sent back (${plural(row.sendBacks, 'time')})`;
  if (row.status === 'ready') return 'Ready, not handed off';
  if (row.status === 'in-scope') return 'In scope';
  if (row.status === 'deciding') return 'Deciding';
  return 'Brief';
}

/** One measure from its source, or plainly unavailable with the reason. */
function measure(label, m) {
  const value = m.value
    ? (m.url ? h('a.lk', { href: m.url, attrs: { target: '_blank', rel: 'noopener' } }, m.value) : h('b', m.value))
    : h('b.out-na', 'Unavailable');
  return h('div.out-m', h('h3', label), value, h('small', m.note));
}

/** What the size says beside the number: over the limit, and whether this slice's own exception allows it. */
export function sizeNote(over, hasException) {
  if (over) return hasException ? ', over, exception' : ', over, no exception';
  return hasException ? ', exception' : '';
}

/** The size chart. A bar is striped only when it went over with an exception granted for its own slice. */
export function sizeChart(chart) {
  const { bars, limit, unit, rulesOnIndex } = chart;
  if (!bars.length) {
    return h('div.out-empty',
      h('p', 'No slice has been sized yet. Once a feature is decided or handed off, its slice size appears here against the limit.'));
  }
  const W = 640, H = 176, base = H - 22;
  const maxVal = Math.max(limit ?? 0, ...bars.map((b) => b.size), 6) * 1.18;
  const n = Math.max(bars.length, 6);
  const bw = W / n;
  const y = (v) => base - (v / maxVal) * (H - 50);
  const f = (v) => v.toFixed(1);

  const defs = svg('defs', {},
    svg('pattern', { id: 'ohx', width: 5, height: 5, patternTransform: 'rotate(45)', patternUnits: 'userSpaceOnUse' },
      svg('rect', { width: 5, height: 5, fill: '#fff' }),
      svg('rect', { width: 2, height: 5, fill: '#000' })));

  const nodes = [defs, svg('line', { x1: 0, x2: W, y1: base, y2: base, stroke: '#a8a8a8' })];

  if (rulesOnIndex != null) {
    const lx = rulesOnIndex * bw - bw * 0.06;
    nodes.push(
      svg('line', { x1: f(lx), x2: f(lx), y1: 6, y2: base, stroke: '#000', 'stroke-dasharray': '2 3' }),
      svg('text', { x: f(lx + 7), y: 15 }, 'team rules turned on'),
      svg('text', { x: f((rulesOnIndex * bw) / 2), y: H - 6, 'text-anchor': 'middle' }, 'before'),
      svg('text', { x: f((rulesOnIndex + (bars.length - rulesOnIndex) / 2) * bw), y: H - 6, 'text-anchor': 'middle' }, 'after'),
    );
  }

  if (Number.isFinite(limit) && limit > 0) {
    const startX = rulesOnIndex != null ? rulesOnIndex * bw - bw * 0.06 : 0;
    nodes.push(
      svg('line', { x1: f(startX), x2: W, y1: f(y(limit)), y2: f(y(limit)), stroke: '#000' }),
      svg('text', { x: W - 4, y: f(y(limit) - 5), 'text-anchor': 'end' }, `limit ${limit} ${unit}`),
    );
  }

  bars.forEach((b, i) => {
    const barH = Math.max(2, base - y(b.size));
    const striped = b.over && b.hasException;
    const fill = !b.handedOff ? '#fff' : b.beforeRules ? '#c4c4c4' : striped ? 'url(#ohx)' : '#000';
    const stroke = !b.handedOff || (b.handedOff && striped && !b.beforeRules) ? '#000' : null;
    const dash = !b.handedOff ? '3 3' : null;
    const inside = b.handedOff && !b.beforeRules && !striped && barH >= 20;
    const rect = svg('rect', {
      class: 'out-grow',
      style: `--d:${i}`,
      x: f(i * bw + bw * 0.22),
      y: f(y(b.size)),
      width: f(bw * 0.56),
      height: f(barH),
      rx: 2,
      fill,
      stroke,
      'stroke-dasharray': dash,
    });
    rect.append(svg('title', {}, `${b.title}: ${shortAmount(b.size, unit)}${b.handedOff ? '' : ' (not handed off yet)'}${sizeNote(b.over, b.hasException)}`));
    const label = svg('text', {
      x: f(i * bw + bw * 0.5),
      y: f(inside ? y(b.size) + 12 : y(b.size) - 5),
      'text-anchor': 'middle',
      style: inside ? 'stroke:none;fill:#fff' : null,
    }, String(b.size));
    nodes.push(rect, label);
    if (rulesOnIndex == null) {
      const cap = b.title.length > 14 ? `${b.title.slice(0, 13)}…` : b.title;
      nodes.push(svg('text', { x: f(i * bw + bw * 0.5), y: H - 6, 'text-anchor': 'middle' }, cap));
    }
  });

  return svg('svg', {
    class: 'out-svg',
    viewBox: `0 0 ${W} ${H}`,
    role: 'img',
    'aria-label': 'Slice size at hand-off against the team limit',
  }, ...nodes);
}

/** Exceptions and send-backs, newest first, each with who and why; an exception names the slice it was granted for. */
export function auditPanel(data, projectId) {
  const events = [
    ...data.exceptions.map((x) => ({ kind: 'Exception', featureId: x.featureId, featureTitle: x.featureTitle, slice: x.slice, by: x.by, at: x.at, why: x.why })),
    ...data.sendBacks.map((x) => ({ kind: 'Sent back', featureId: x.featureId, featureTitle: x.featureTitle, by: x.by, at: x.at, why: x.why })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  if (!events.length) return null;
  return h('section.out-panel',
    h('h2', 'Exceptions and send-backs'),
    h('p', 'Recorded by Playout with who made the call and why.'),
    h('ul.out-audit', events.map((ev) => h('li',
      h('span.tag', ev.kind),
      h('div',
        h('a.lk', { href: `/p/${encodeURIComponent(projectId)}/f/${encodeURIComponent(ev.featureId)}` }, ev.featureTitle),
        ev.slice ? ` · slice ${ev.slice}` : null,
        h('p', ev.why || 'No note recorded.')),
      h('small', `${ev.by}, ${relTime(ev.at)}`)))));
}

/** Mounts the Outcomes view at `/p/:project/outcomes`. */
export function mountOutcomes(root, { project: projectId }, { navigate }) {
  const cleanups = [];
  let alive = true;

  const from = new URLSearchParams(location.search).get('from');
  const backHref = from && from.startsWith(`/p/${encodeURIComponent(projectId)}`) ? from : `/p/${encodeURIComponent(projectId)}`;
  const backLabel = from?.includes('/f/') ? 'Back to feature' : 'Back to project';

  const top = topBar({
    crumbs: [
      { label: 'Projects', href: '/' },
      { label: getState().project?.name ?? projectId, href: `/p/${encodeURIComponent(projectId)}` },
      { label: 'Outcomes' },
    ],
    right: [peopleList(cleanups), seatControl(cleanups)],
  });

  const docIn = h('div.doc-in.out-in');
  const center = h('main.center.out-center', h('div.doc', docIn));
  const right = h('aside.right.out-right', { attrs: { 'aria-label': 'About Outcomes' } });
  const shell = h('div.out-shell', center, right);
  root.append(h('div.view.out-view', top, shell));

  actions.closeFeature();
  if (getState().project?.id !== projectId) actions.openProject(projectId, { quiet: true });

  function paintLoading() {
    clear(docIn, skeleton(6));
    clear(right, skeleton(4));
  }

  function paintError(message) {
    clear(docIn, stateBlock({
      glyph: 'doc',
      title: 'Outcomes could not be loaded',
      text: message,
      acts: [
        h('button.btn.pri', { type: 'button', onclick: () => load() }, 'Try again'),
        h('a.btn', { href: backHref }, backLabel),
      ],
    }));
    clear(right);
  }

  function paint(data) {
    document.title = `Outcomes · ${data.projectName} · Playout`;
    const crumbProject = top.querySelectorAll('.crumb a')[1];
    if (crumbProject) { crumbProject.textContent = data.projectName; crumbProject.title = data.projectName; }

    const limText = Number.isFinite(data.limit) ? `${data.limit} ${data.unit}` : 'no set limit';
    const tiles = h('section.out-tiles', { attrs: { 'aria-label': 'Summary numbers' } },
      data.tiles.map((t, i) => h('div.out-tile', { style: { '--d': i } },
        h('b', t.value),
        h('span', t.label),
        h('small', t.sub))));

    const chartPanel = h('section.out-panel',
      h('h2', 'Slice size at hand-off'),
      h('p', `One bar per slice, oldest first, in engineering ${data.unit}. The line is the slice limit of ${limText}. A striped bar went over with a logged exception. A dashed bar is decided, not handed off yet.`),
      sizeChart(data.chart));

    const slicesPanel = h('section.out-panel',
      h('h2', 'Recent slices'),
      h('p', 'Size, send-backs, exceptions and agent spend come from Playout.'),
      data.slices.length
        ? h('div.out-tblw',
          h('table.out-tbl',
            h('thead', h('tr', ['Feature', 'Slice', 'Size', 'Outcome', 'Agent spend'].map((col) => h('th', col)))),
            h('tbody', data.slices.map((r) => {
              const sizeText = Number.isFinite(r.size)
                ? `${shortAmount(r.size, r.unit)}${sizeNote(r.over > 0, r.hasException)}`
                : '–';
              const spendText = formatSpend(r.spendUsd) ?? '–';
              return h('tr',
                h('td', h('a.lk', { href: `/p/${encodeURIComponent(projectId)}/f/${encodeURIComponent(r.id)}` }, r.title)),
                h('td', r.sliceLabel),
                h('td.n', { title: r.sliceExceptions.map((x) => `Exception by ${x.by}: ${x.why}`).join('\n') || '' }, sizeText),
                h('td', outcomeLabel(r)),
                h('td.n', spendText));
            }))))
        : h('p.out-none', 'No features in this project yet.'));

    const shipped = data.slices.filter((r) => r.shipped);
    const shippedPanel = h('section.out-panel',
      h('h2', 'Shipped slices'),
      h('p', 'Review wait and merges come from pull requests on GitHub, or local merge commits. Bug causes come from closed GitHub issues. A pull request counts when it holds a commit Playout built for the slice or names the feature id; a commit or issue when it names the feature id. Only records since the slice’s round started count. Spend comes from Playout’s own run records.'),
      shipped.length
        ? h('ul.out-ships', shipped.map((r) => h('li.out-ship',
          h('div.out-ship-k',
            h('a.lk', { href: `/p/${encodeURIComponent(projectId)}/f/${encodeURIComponent(r.id)}` }, r.title),
            h('small', `Slice ${r.sliceLabel} · ${r.id}`)),
          h('div.out-ms',
            measure('Review wait', r.delivery.reviewWait),
            measure('Merged spend', r.delivery.mergedSpend),
            measure('Bug causes', r.delivery.bugCauses)))))
        : h('p.out-none', 'No slice has been handed off or merged yet.'));

    const audit = auditPanel(data, projectId);

    const bugsPanel = h('section.out-panel',
      h('h2', 'Bugs traced back to their cause'),
      h('p', `Every closed bug on a Playout slice gets one of three causes. The middle row is the one a spec tool answers for: a state nobody decided. ${data.integrations.tracker ? 'Counted from closed GitHub issues labeled with their cause, before and after team rules turned on.' : `Unavailable: ${data.integrations.note ?? 'GitHub was not read'}.`}`),
      h('div.out-tblw',
        h('table.out-tbl',
          h('thead', h('tr', ['Cause', 'Before', 'After', 'What happens next'].map((col) => h('th', col)))),
          h('tbody', data.bugs.map((b) => h('tr',
            h('td', b.cause),
            h('td.n', b.before ?? '–'),
            h('td.n', b.after ?? '–'),
            h('td', b.next)))))));

    clear(docIn,
      h('header',
        h('div.doc-k',
          h('span.tag.ink', 'From Playout'),
          h('span', `${data.projectName} · ${plural(data.slices.length, 'feature')}`)),
        h('h1', 'Outcomes'),
        h('p.doc-l', 'What happened to the slices this team handed off, and whether smaller, clearer input is showing up downstream.')),
      tiles,
      chartPanel,
      slicesPanel,
      shippedPanel,
      audit,
      bugsPanel);

    clear(right,
      h('div.sec',
        h('div.sec-k', h('span', 'Outcomes'), h('span.tag', 'Live from project')),
        h('h3', 'Is better input paying off?'),
        h('p', 'Every slice that leaves Playout carries its size, its ready check and what happened to it next. This page is for the person who answers for delivery.')),
      h('div.sec', { style: { '--d': 1 } },
        h('h4', 'Known without any integration'),
        h('ul.kv',
          h('li', h('b', 'Slice size'), ' against the limit'),
          h('li', h('b', 'Hand-offs, send-backs, exceptions'), ' and who made them'),
          h('li', h('b', 'Agent spend'), ' recorded on runs in this project'))),
      h('div.sec', { style: { '--d': 2 } },
        h('h4', 'Read from GitHub and git'),
        h('ul.kv',
          h('li', h('b', 'Review wait'), ' from pull request open to merge'),
          h('li', h('b', 'Merged-slice spend'), ' across every build and fix'),
          h('li', h('b', 'Bugs by cause:'), ' build, spec gap or decision')),
        h('p', { style: { marginTop: '10px' } }, data.integrations.tracker
          ? `${data.integrations.note}, signed in on this Mac.`
          : `${data.integrations.note ?? 'GitHub was not read'}.${data.integrations.sourceControl ? ' Merges come from local git.' : ''} Each measure stays unavailable until there is evidence for it.`)),
      h('div.sec-act',
        h('button.btn.pri.wide', { type: 'button', onclick: () => navigate(backHref) }, backLabel)));
  }

  async function load() {
    paintLoading();
    try {
      const data = await api.outcomes(projectId);
      if (alive) paint(data);
    } catch (error) {
      if (alive) paintError(error.message);
    }
  }

  load();
  return () => {
    alive = false;
    cleanups.forEach((fn) => fn());
  };
}
