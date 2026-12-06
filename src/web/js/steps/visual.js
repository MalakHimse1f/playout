// Visual direction: for a new or early app, a few directions an agent drew from named design approaches.
// Options with device samples, then one option with its cross-platform tokens to accept or reject, then the accepted
// direction, whose tokens go into the spec. Layout keeps plain wireframes: only this step draws the samples.
// Left: the directions. Center: the options, or one option under review. Right: what happens to the accepted one.

import * as R from '/core/record.js';
import { deviceName } from '/core/targets.js';
import { api, jobId } from '../api.js';
import { stateBlock } from '../chrome.js';
import { clear, dialog, h, icon, toast } from '../ui.js';
import { familyFor, sampleHTML, sampleSize } from '../visual/sample.js';

const VERDICT = { accepted: 'Accepted', rejected: 'Rejected' };
const running = (s) => s.job?.state === 'running' && s.job.stage === 'visual';

/** One pose per device the feature ships to: the first, as Layout draws first. */
function poses(record, settings) {
  const seen = new Set();
  return R.targetStates(record, settings ?? {}).filter(({ target }) => !seen.has(target) && seen.add(target));
}

/** A device sample scaled into a box `w` by `h` pixels. */
function sample(option, { target, state }, w, hgt) {
  const size = sampleSize(target, state);
  const fs = Math.min(w / size.w, hgt / size.h);
  return h('figure.vs-dev', { data: { target } },
    h('div.vs-frame', { style: { fontSize: `${fs}px`, width: `${size.w * fs}px`, height: `${size.h * fs}px` }, innerHTML: sampleHTML(option, target, state) }),
    h('figcaption', deviceName(target)));
}

export default {
  id: 'visual',
  label: 'Visual',

  status(view, state) {
    if (state && running(state)) return 'running';
    const record = view?.record;
    if (!record?.visual) return 'empty';
    return R.approvedVisual(record) ? 'done' : 'needs you';
  },

  mount({ left, center, right, state, actions, frame }) {
    const ui = { open: null };
    const list = h('div.pane-b');
    left.append(h('div.pane-h', h('h2', 'Visual direction'), h('p', 'Directions for a new app')), list);
    const docIn = h('div.doc-in.vs');
    center.append(h('div.doc', docIn));
    const side = h('div.vs-side');
    right.append(side);

    async function propose() {
      // New directions land unreviewed, so an accepted one is cleared: ask first.
      const accepted = R.approvedVisual(state.get().view?.record);
      if (accepted && !(await dialog({
        title: 'Propose new directions?',
        sub: `When the new set lands, ${accepted.name} is no longer accepted and its tokens leave the spec.`,
        body: h('p.dim', 'The other verdicts here are cleared too.'),
        actions: [{ label: 'Keep it' }, { label: 'Propose new directions', primary: true, on: () => true }],
      }))) return;
      try {
        if (jobId(await api.visual(frame.projectId, frame.featureId))) toast('Finding visual directions. They land here.');
      } catch (error) {
        toast(error.message, { quiet: error.refused });
      }
    }
    // The reports package is optional (PL-097): the step loads its cards when it can, and works without them.
    let reportsUi = null;
    import('../backlog/reports.js').then((m) => { reportsUi = m; paint(); }).catch(() => {});
    const review = (id, verdict) => actions.applyOp('reviewVisual', id, verdict);
    const open = (id) => { ui.open = id; paint(); docIn.parentElement.scrollTop = 0; };

    function tag(record, id) {
      const v = record.visual.verdicts[id]?.verdict;
      return h('span.tag.vs-v', { data: { v: v ?? 'open' } }, VERDICT[v] ?? 'Not reviewed');
    }

    function options(record, settings) {
      const devices = poses(record, settings);
      return [
        h('header',
          h('div.doc-k', h('span', 'Visual direction'), h('span', '·'), h('b', record.title)),
          h('h1', 'Direction options'),
          h('p.doc-l', 'Review visual options. Open one to see its tokens, then accept or reject it. The accepted direction’s tokens go into the spec.')),
        h('div.vs-grid', record.visual.options.map((o) => h('button.vs-card', { type: 'button', data: { option: o.id }, onclick: () => open(o.id) },
          h('div.vs-card-h', h('b', o.name), tag(record, o.id)),
          h('div.vs-devs', devices.map((pose) => sample(o, pose, 200, 230))),
          h('p', o.summary)))),
      ];
    }

    function tokens(o, devices) {
      const { type, spacing, radius, color, shadow } = o.tokens;
      return h('section.vs-tokens', { data: { k: 'tokens' } },
        h('h2', 'Cross-platform tokens'),
        h('p', 'Sizes are in points: pt on Apple platforms, dp on Android, CSS px on the web.'),
        h('h3', 'Type'),
        h('table.vs-type',
          h('thead', h('tr', h('th', 'Role'), h('th', 'Size'), h('th', 'Weight'), devices.map(({ target }) => h('th', deviceName(target))))),
          h('tbody', type.map((t) => h('tr', h('td', t.role), h('td', `${t.size}/${t.line}`), h('td', String(t.weight)),
            devices.map(({ target }) => h('td', familyFor(t, target))))))),
        h('h3', 'Spacing'),
        h('div.vs-row', spacing.map((x) => h('span.vs-space', h('i', { style: { width: `${Math.min(x.value, 64)}px` } }), `${x.name} ${x.value}`))),
        h('h3', 'Radius'),
        h('div.vs-row', radius.map((x) => h('span.vs-radius', h('i', { style: { borderRadius: `${x.value}px` } }), `${x.name} ${x.value}`))),
        h('h3', 'Color'),
        h('div.vs-row', color.map((x) => h('span.vs-color', h('i', { style: { background: x.value } }), h('span', x.name, h('small.mono', x.value))))),
        h('h3', 'Shadow'),
        h('div.vs-row', shadow.map((x) => h('span.vs-shadow', h('i', { style: { boxShadow: `${x.x}px ${x.y}px ${x.blur}px ${x.color}${Math.round(x.opacity * 255).toString(16).padStart(2, '0')}` } }), `${x.name} ${x.y}/${x.blur}`))));
    }

    function one(record, settings, o) {
      const devices = poses(record, settings);
      const v = record.visual.verdicts[o.id]?.verdict;
      const skills = record.visual.skills.filter((x) => o.skills.includes(x.id));
      const pressed = (verdict) => ({ type: 'button', attrs: { 'aria-pressed': String(v === verdict) }, data: { verdict },
        onclick: () => review(o.id, v === verdict ? 'clear' : verdict) });
      return [
        h('button.btn.sm.vs-back', { type: 'button', onclick: () => open(null) }, 'All directions'),
        h('header',
          h('div.doc-k', h('span', 'Visual direction'), h('span', '·'), h('b', o.name)),
          h('h1', o.name, ' ', tag(record, o.id)),
          h('p.doc-l', o.summary),
          h('p.vs-skills', 'Drawn from ', skills.map((x) => x.name).join(', '), '.')),
        h('section', h('h2', 'Device samples'), h('div.vs-devs.big', devices.map((pose) => sample(o, pose, 300, 420)))),
        tokens(o, devices),
        h('section.vs-review', { data: { k: 'review' } },
          h('h2', 'Review'),
          h('div.acts',
            h('button.btn', pressed('rejected'), v === 'rejected' ? 'Rejected' : 'Reject'),
            h('button.btn.pri', pressed('accepted'), v === 'accepted' ? 'Accepted' : 'Accept'))),
      ];
    }

    function paintSide(record) {
      const approved = R.approvedVisual(record);
      clear(side,
        approved ? h('div.sec', { data: { k: 'approved' } },
          h('div.sec-k', 'Accepted direction'), h('h3', approved.name),
          h('p', 'Its type, spacing, radius, color and shadow tokens go into the spec for the build agent.'),
          h('div.sec-act', h('button.btn.wide', { type: 'button', onclick: () => frame.go('spec') }, 'Open the spec'))) : h('div.sec',
          h('div.sec-k', 'How it works'), h('h3', 'Accept one direction'),
          h('p', 'Its tokens go into the spec for the build agent. Reject the ones that do not fit.')),
        // A build agent's report about a token line of the accepted direction is shown here, where it is changed (PL-138).
        approved && reportsUi ? reportsUi.visualReports({ s: state.get(), repaint: paint }) : null,
        h('div.sec', { data: { k: 'layout' } },
          h('div.sec-k', 'Layout'), h('h3', 'Wireframes stay plain'),
          h('p', 'The samples stay in this step. Layout keeps unstyled wireframes, so you judge structure apart from style.'),
          R.effectiveSteps(record, state.get().project?.settings ?? {}).includes('layout')
            ? h('div.sec-act', h('button.btn.wide', { type: 'button', onclick: () => frame.go('layout') }, 'Go to Layout')) : null),
        record.visual && !record.handoff && R.visualEligible(record) ? h('div.sec',
          h('div.sec-k', 'Other directions'),
          h('p', 'Ask again for a new set. The verdicts here are cleared.'),
          h('div.sec-act', h('button.btn.wide', { type: 'button', disabled: running(state.get()), onclick: propose }, 'Propose new directions'))) : null);
    }

    function paintList(record) {
      if (!record.visual) return clear(list, h('p.pane-note', 'The directions show here once an agent proposes them.'));
      const item = (id, title, extra) => h(`button.oti${ui.open === id ? '.on' : ''}`, { type: 'button', data: { option: id ?? 'all' }, onclick: () => open(id) }, h('strong', title, extra));
      clear(list,
        h('div.ot', item(null, 'All directions'), record.visual.options.map((o) => item(o.id, o.name, tag(record, o.id)))),
        h('h4', 'Drawn from'),
        h('ul.vs-skill-list', record.visual.skills.map((x) => h('li', h('b', x.name), h('small', x.why)))));
    }

    function paint() {
      const s = state.get();
      const record = s.view?.record;
      if (!record) return;
      const settings = s.project?.settings;
      paintSide(record);
      paintList(record);
      if (running(s)) {
        return clear(docIn, h('div.rs-wait', h('div.doc-k', h('span', 'Visual direction'), h('span', '·'), h('b', 'running')),
          h('h1', 'Finding directions'), h('div.rs-live', h('i.job-dot'), h('span.mono', s.job?.line || 'Starting'))));
      }
      if (!record.visual) {
        return clear(docIn, stateBlock({
          glyph: 'search', title: 'No directions yet',
          text: 'An agent draws on one to three named design approaches and proposes a few directions, each with samples for your devices and tokens for the build.',
          acts: [h('button.btn.pri', { type: 'button', onclick: propose }, 'Find visual directions', icon('arrow'))],
        }));
      }
      const o = record.visual.options.find((x) => x.id === ui.open);
      if (!o) ui.open = null;
      clear(docIn, ...(o ? one(record, settings, o) : options(record, settings)));
    }

    state.select((s) => [s.view?.record, s.job?.state, s.job?.stage, s.job?.line], paint);
  },
};
