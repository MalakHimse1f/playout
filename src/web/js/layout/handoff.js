// The right pane of the Spec: the ready check first and always, then the hand-off for the seat you are in,
// then the files. The check itself comes from record.js; nothing here decides whether a line passes.

import { holds } from '../../../core/seats.js';
import { asSentence } from '/core/legible.js';
import { conceptLayoutCurrent, heldAssumptions, settingsForSlice, sliceNumber, templateMissing } from '/core/record.js';
import { renderBrief, renderFeature } from '/core/render.js';
import { api } from '../api.js';
import { getState } from '../state.js';
import { disclosure } from '../controls.js';
import { jumpForReadyCheck } from '../frame.js';
import { wantCheckFocus } from './check.js';
import { departureDialog, departureRequests } from '../settings/playbook.js';
import { acceptSliceDialog } from '../settings/profile.js';
import { isSingle } from '/core/single-slice.js';
import { clear, dialog, h, icon, modKey, plural, relTime, seatName, toast } from '../ui.js';
import { aboutTemplate, fileUrl, playbookPath } from './model.js';
import { commentWords } from './names.js';

const FIX = {
  facts: ['decide', 'Fix in Decide'], open: ['decide', 'Fix in Decide'], allowance: ['scope', 'Fix in Scope'],
  signoff: ['decide', 'Fix in Decide'], states: ['decide', 'Fix in Decide'], then: ['decide', 'Fix in Decide'],
  layout: ['layout', 'Fix in Layout'], footing: ['research', 'Fix in Research'], assumptions: ['research', 'Fix in Research'],
  'engineering-refs': ['decide', 'Fix in Decide'], 'single-slice': ['decide', 'Fix in Decide'],
  'capability-outcomes': ['layout', 'Describe missing outcome'], 'capability-surfaces': ['layout', 'Fix in Layout'],
  'capability-signoff': ['decide', 'Review addition'], 'capability-targets': ['decide', 'Review target support'],
  'playbook-slots': ['spec', 'Fill required details'], 'playbook-checklist': ['decide', 'Fix in Decide'],
  'playbook-length': ['spec', 'Read the spec'], 'profile-correction': ['profile', 'Open Project profile'],
};
const FILES = [
  ['out/spec.md', 'The spec, as shown here'],
  ['out/slice.feature', 'The scenarios as Gherkin'],
  ['out/prototype.html', 'The offline concept walkthrough'],
  ['out/brief.md', 'The brief for a coding agent'],
  ['out/backlog.json', 'The backlog'],
  ['out/record.json', 'The whole record'],
  ['out/screens.json', 'The routes to capture'],
  ['out/surfaces.json', 'Measured surfaces and absent targets'],
  ['out/mapped-orders.json', 'Work orders with mapped fields'],
  ['out/mapped-orders.md', 'Work orders in the playbook format'],
];

/**
 * The feature's order files Playout could not write again, from the feature's `ordersOutOfDate`: they say what an
 * earlier plan said, so the feature shows its orders are out of date, each file with why in plain words (PL-169).
 */
export function ordersOutOfDateNote(stale) {
  if (!stale?.length) return null;
  return h('p.sp-err', h('b', `${plural(stale.length, 'work order')} out of date. `),
    stale.map((o) => `${o.file} was not written again. ${asSentence(o.why)} `).join(''),
    'Export again once that is fixed. An order copied from the Backlog carries its current text.');
}

export const dayOf = (at) => {
  const t = Date.parse(at);
  return Number.isNaN(t) ? String(at) : new Date(t).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const allPass = (view) => view.ready.every((l) => l.pass);
export const released = (handoff) => Boolean(handoff && (handoff.accepted || handoff.released));
const engineers = (seat) => holds(seat, ['engineering', 'lead']);
const products = (seat) => holds(seat, ['product', 'lead']);

/** Puts text on the clipboard. Where the browser will not (a shared link without https), shows it to be copied. */
export async function copy(text, what) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied`);
  } catch {
    const area = h('textarea.ta.mono.sp-copyarea', { value: text, readOnly: true, attrs: { rows: 14, 'aria-label': what } });
    setTimeout(() => { area.focus(); area.select(); area.scrollTop = 0; }, 60);
    dialog({ title: `Copy ${what.toLowerCase()}`, sub: `This browser would not write to the clipboard. Press ${modKey()} C to copy the selected text.`, body: area, wide: true, actions: [{ label: 'Done' }] });
  }
}

/** Says what a hand-off will lock and what is assumed, then hands off. Resolves true when it was done. */
export async function confirmHandOff(actions, view) {
  const done = await dialog({
    title: `Hand off slice ${sliceNumber(view.record)}`,
    sub: `Spec version ${view.specVersion}. The slice is locked, and engineering accepts it or sends one decision back.`,
    body: h('p.dim', `${plural(view.scenarios[1].length, 'scenario')} to build. ${view.assumptions.length ? `${plural(view.assumptions.length, 'assumption')} for engineering to confirm.` : 'Nothing is assumed.'}`),
    actions: [{ label: 'Not yet' }, { label: 'Hand it off', primary: true, on: async () => ((await actions.applyOp('handOff')) ? true : null) }],
  });
  if (done) toast('Handed off. The slice is locked.');
  return Boolean(done);
}

/** Says whose name goes on what, then accepts. Resolves true when it was done. */
export async function confirmAccept(actions, view) {
  const projectId = getState().project?.id;
  let profile;
  try {
    profile = (await api.profile.read(projectId)).current?.profile ?? null;
  } catch (error) {
    toast(error.message, { quiet: true });
    return false;
  }
  const done = await acceptSliceDialog({}, { view, profile, onDone: () => actions.refreshFeature() });
  return Boolean(done);
}

/** The one next step for this seat, or null: { label, run, disabled }. */
export function nextAct(ctx, view, seat, { handOffNow, acceptNow }, settings) {
  if (view.record.brief?.concept) return null;
  const { handoff } = view.record;
  if (!handoff) {
    const left = view.ready.filter((l) => !l.pass).length;
    if (!products(seat)) return left ? null : { label: 'Waiting for product to hand off', disabled: true };
    // A slice is handed off as a spec: with the project's template missing there is none.
    if (!left && templateMissing(settingsForSlice(view.record, settings ?? {}))) return { label: 'No spec to hand off', disabled: true };
    return { label: left ? `${plural(left, 'check')} left before hand-off` : `Hand off slice ${sliceNumber(view.record)}`, disabled: Boolean(left), run: handOffNow };
  }
  if (!released(handoff)) {
    if (view.record.profilePendingCorrection?.status === 'pending') return { label: 'Waiting for profile correction', disabled: true };
    if (engineers(seat)) return { label: `Accept slice ${sliceNumber(view.record)}`, run: acceptNow };
    return { label: 'Waiting for an engineer to accept', disabled: true };
  }
  return { label: 'See the work orders', run: () => ctx.frame.go('backlog') };
}

/**
 * createSide({ ctx, el, onComment(commentRef), onSendBack(), onExport(), acts })
 * → { paint(data) }  data: { state, view, text (the spec, or null), exported: { busy, error, same } }
 */
export function createSide({ ctx, el, onComment, onSendBack, onExport, acts }) {
  let painted = '';
  const open = new Set(); // disclosures left open

  // The assumptions that change the build, each with its owner decision (PL-219): the one place a person decides them.
  function heldRow(view, l, seat) {
    const held = heldAssumptions(view.record);
    const decide = (a, action, answer) => ctx.actions.applyOp('decideAssumption', a.key, action, ...(answer ? [answer] : []));
    const answer = (a) => {
      const words = h('textarea.ta', { rows: 3, maxLength: 1000, attrs: { 'aria-label': 'Your answer' } });
      dialog({
        title: 'Answer the assumption',
        sub: a.text,
        body: h('label.field', h('span.lbl', 'What should be built instead?'), words),
        actions: [{ label: 'Cancel' }, { label: 'Answer', primary: true, on: async () => {
          if (!words.value.trim()) { words.focus(); throw new Error('Write the answer first.'); }
          return (await decide(a, 'answer', words.value.trim())) ? true : null;
        } }],
      });
    };
    const person = holds(seat, ['product', 'engineering', 'lead']);
    return h('li.sp-check.fail', { data: { check: l.id } },
      h('i.sp-mark', { attrs: { role: 'img', 'aria-label': 'Does not pass' } }),
      h('div',
        h('b', l.label),
        h('p.sp-held-k', `${plural(held.length, 'assumption')} ${held.length === 1 ? 'changes' : 'change'} the build and ${held.length === 1 ? 'needs' : 'need'} an owner`),
        h('ul.sp-held', held.map((a) => h('li', { data: { assumption: a.key } },
          h('span', a.text),
          person ? h('div.sp-held-acts',
            h('button.btn.sm', { type: 'button', data: { k: 'accept-default' }, onclick: () => decide(a, 'accept') }, 'Accept as default'),
            h('button.lk', { type: 'button', data: { k: 'answer' }, onclick: () => answer(a) }, 'Answer')) : null)))));
  }

  function readyRow(view, l, seat) {
    if (l.id === 'assumptions' && !l.pass && heldAssumptions(view.record).length) return heldRow(view, l, seat);
    const items = l.pass ? [] : commentWords(view.record, l.detail).split('; ');
    const comments = l.id === 'comments' ? view.record.comments.filter((c) => c.state === 'open')
      .sort((a, b) => Number(b.on.kind === 'slice') - Number(a.on.kind === 'slice')) : [];
    const fix = l.id === 'open' && /question is open on/.test(l.detail) ? ['backlog', 'Fix in the backlog']
      : l.id === 'allowance' && isSingle(view.record) ? ['decide', 'Fix in Decide'] : FIX[l.id];
    return h(`li.sp-check${l.pass ? '.pass' : '.fail'}`, { data: { check: l.id }, title: l.pass ? l.detail : null },
      h('i.sp-mark', { attrs: { role: 'img', 'aria-label': l.pass ? 'Passes' : 'Does not pass' } }, l.pass ? icon('ok') : null),
      h('div',
        h('b', l.label),
        l.pass
          ? null
          : l.id === 'comments'
            ? h('ul', comments.slice(0, 4).map((c) => h('li', h('button.lk', { type: 'button', onclick: () => onComment(c) }, `${c.author}: ${c.text}`))))
            : [h('ul', items.slice(0, 3).map((t) => h('li', t))),
              items.length > 3 ? details(`more:${l.id}`, `${items.length - 3} more`, h('ul', items.slice(3).map((t) => h('li', t)))) : null,
              fix?.[0] === 'profile' ? h('a.lk.sp-fix', { href: `/p/${encodeURIComponent(ctx.frame.projectId)}/settings/profile` }, fix[1])
                : fix ? h('button.lk.sp-fix', { type: 'button', onclick: () => {
                  if (l.id === 'layout') wantCheckFocus(view.record);
                  if (!jumpForReadyCheck(l.id, { ...ctx, go: ctx.frame.go, record: view.record, line: l })) ctx.frame.go(fix[0]);
                } }, fix[1]) : null]));
  }

  const details = (id, summary, body) => disclosure({ key: id, cls: 'sp-more', summary, body, open: open.has(id), onToggle: (on) => (on ? open.add(id) : open.delete(id)) });

  function handoffSection(view, seat) {
    const { record } = view;
    const { handoff } = record;
    const openComments = record.comments.filter((c) => c.state === 'open').length;
    const parts = [];
    if (!handoff) {
      parts.push(h('h4', 'Hand-off'));
      if (!allPass(view)) {
        parts.push(h('p', products(seat)
          ? 'The slice can be handed off when every line above passes.'
          : 'Product hands off when every line above passes. Engineering can comment on any decision before then.'));
      } else if (products(seat)) {
        parts.push(h('p', `Handing off locks the slice as spec version ${view.specVersion}. After that a decision changes only through a version product and engineering both back.`));
        if (seat === 'lead') parts.push(h('p.sp-seat', 'As lead you can hand off. The record shows it as product, by your name.'));
      } else {
        parts.push(h('p', 'Ready. Product hands off. Switch your seat to product if that is you.'));
      }
    } else if (!released(handoff)) {
      parts.push(h('h4', 'Waiting for engineering'),
        h('p', `Handed off by ${handoff.by}, ${relTime(handoff.at)}. The slice is locked.`),
        h('p', engineers(seat)
          ? 'Read the slice, then accept it or return it for revision.'
          : 'A named engineer accepts the slice or returns it for revision.'),
        engineers(seat) ? h('button.btn.sm', { type: 'button', data: { k: 'return-revision' }, onclick: () => {
          const reason = h('textarea.ta', { rows: 3, maxLength: 1000, attrs: { 'aria-label': 'Reason for returning the slice' } });
          dialog({
            title: 'Return for revision',
            sub: `Spec version ${handoff.version} will reopen for revision. This records your first-review decision.`,
            body: h('label.field', h('span.lbl', 'What needs to change?'), reason),
            actions: [{ label: 'Cancel' }, { label: 'Return slice', primary: true, on: async () => {
              if (!reason.value.trim()) { reason.focus(); throw new Error('Give a reason for returning the slice.'); }
              return (await ctx.actions.applyOp('returnForRevision', handoff.version, reason.value.trim())) ? true : null;
            } }],
          });
        } }, 'Return for revision') : null);
    } else {
      parts.push(h('h4', handoff.accepted ? 'Accepted' : 'Handed off'),
        h('p', handoff.accepted
          ? `Accepted by ${handoff.accepted.by} on ${dayOf(handoff.accepted.at)}. The work orders can start.`
          : 'This team releases the work at hand-off. The work orders can start.'),
        h('p', 'A change from here goes through a comment on the decision.'));
    }
    if (record.profilePendingCorrection?.status === 'pending') {
      parts.push(h('h4', 'Waiting for profile correction'),
        h('p', `${record.profilePendingCorrection.by} proposed a correction. Owner engineering can review it in Project profile.`),
        h('a.lk', { href: `/p/${encodeURIComponent(ctx.frame.projectId)}/settings/profile` }, 'Open Project profile'));
    }
    if (!handoff && holds(seat, ['product', 'engineering', 'lead'])) {
      parts.push(...departureRequests(ctx, record, seat));
      parts.push(h('button.btn.sm', { type: 'button', onclick: () => departureDialog(ctx) }, 'Request to skip a step'));
    }
    if (handoff && openComments) parts.push(h('p', h('b', `${plural(openComments, 'comment')} open. `), h('button.lk', { type: 'button', onclick: () => onComment(record.comments.find((c) => c.state === 'open')) }, 'Read it in the spec')));
    if (view.scenarios[1].length) {
      parts.push(h('button.btn.sm.sp-back', { type: 'button', onclick: () => onSendBack() },
        handoff && engineers(seat) ? 'Send one decision back' : 'Comment on a decision'));
    }
    return h('div.sec', { style: { '--d': 1 } }, parts);
  }

  function fileSection(data) {
    const { state: s, view, text, exported } = data;
    const files = s.feature.files ?? [];
    const have = FILES.filter(([p]) => files.includes(p) && (p !== 'out/prototype.html' || (conceptLayoutCurrent(view.record, s.project?.settings) && s.feature?.prototypeRevision === view.specVersion)));
    const orders = files.filter((p) => p.startsWith('out/orders/'));
    const wires = files.filter((p) => p.startsWith('out/wires/'));
    const stale = s.feature.ordersOutOfDate ?? [];
    const owner = s.me?.owner !== false;
    const link = (path, label, note) => h('li', h('a', { href: fileUrl(s, path), target: '_blank', rel: 'noopener' }, h('code', label)), note ? h('span', note) : null);
    const orderName = (path) => {
      const id = path.replace(/^out\/orders\/|\.md$/g, '');
      return view.record.stage.plan?.orders.find((o) => o.id === id)?.title ?? '';
    };
    const dir = s.project?.dir ?? '';
    const sep = dir.includes('\\') ? '\\' : '/';
    const folder = dir ? [dir.replace(/[\\/]+$/, ''), '.playout', 'features', s.feature.id].join(sep) : '';
    const concept = Boolean(view.record.brief?.concept);
    const brief = allPass(view) || Boolean(view.record.handoff);
    const make = (render, what) => () => {
      let out;
      try { out = render(view.record, settingsForSlice(view.record, s.project.settings)); } catch (error) { toast(error.message, { quiet: true }); return; }
      copy(out, what);
    };

    return h('div.sec', { style: { '--d': 2 } },
      h('h4', 'Files'),
      have.length || orders.length || wires.length
        ? [
          h('p.sp-same', exported.same === false ? 'The spec file is older than what is on screen.' : exported.same ? 'The spec file matches what is on screen.' : 'In the feature folder:'),
          h('ul.sp-files', have.map(([p, note]) => link(p, p.slice(4), note))),
          orders.length ? details('orders', plural(orders.length, 'work order'), h('ul.sp-files', orders.map((p) => link(p, p.slice(11), [orderName(p), stale.some((o) => o.file === p.slice(11)) ? 'out of date' : ''].filter(Boolean).join(' · '))))) : null,
          ordersOutOfDateNote(stale),
          wires.length ? details('wires', plural(wires.length, 'wireframe picture'), h('ul.sp-files', wires.map((p) => link(p, p.slice(10))))) : null,
        ]
        : h('p', concept ? 'Export saves the spec, scenarios and any drawings in this project.' : 'Nothing is exported yet. Export writes the spec, the scenarios, the agent brief, the backlog and the wireframe pictures into the feature folder.'),
      exported.error ? h('p.sp-err', exported.error, aboutTemplate(exported.error) ? [' ', h('a.lk', { href: playbookPath(ctx.frame.projectId) }, 'Open the Playbook')] : null) : null,
      h('button.btn.sm.sp-export', { type: 'button', disabled: !owner || exported.busy, class: { busy: exported.busy }, data: { k: 'export' }, onclick: () => onExport() },
        exported.busy ? 'Exporting' : exported.done ? 'Export again' : 'Export the files', exported.busy ? null : h('kbd', 'E')),
      owner ? null : h('p.sp-seat', 'Only the owner of this Playout can export.'),
      h('div.sp-copies',
        h('button.btn.sm', { type: 'button', disabled: !text, data: { k: 'copy-spec' }, onclick: () => copy(text, 'The spec') }, 'Copy the spec'),
        h('button.btn.sm', { type: 'button', data: { k: 'copy-feature' }, onclick: make(renderFeature, 'The .feature file') }, 'Copy the .feature'),
        concept ? null : h('button.btn.sm', { type: 'button', disabled: !brief, data: { k: 'copy-brief' }, onclick: make(renderBrief, 'The agent brief') }, 'Copy the agent brief')),
      concept || brief ? null : h('p.sp-seat', 'The agent brief can be copied once the ready check passes, so no agent builds from a slice that is not ready.'),
      folder ? h('div.sp-folder',
        h('span', 'On disk'),
        h('code', folder),
        h('button.lk', { type: 'button', data: { k: 'copy-path' }, onclick: () => copy(folder, 'The folder path') }, 'Copy the path')) : null);
  }

  function paint(data) {
    const { state: s, view, text, exported } = data;
    const seat = s.me?.seat ?? 'lead';
    const act = nextAct(ctx, view, seat, acts, s.project?.settings);
    const key = JSON.stringify([view.ready, view.record.handoff, view.record.profilePendingCorrection, view.record.departures, seat, s.me?.owner, s.feature.files, s.feature.ordersOutOfDate, exported, view.specVersion, view.record.comments, Boolean(text), view.scenarios[1].length, act?.label]);
    if (key === painted) return;
    const first = painted === '';
    painted = key;
    el.classList.toggle('quiet', !first);
    const passed = view.ready.filter((l) => l.pass).length;
    const scroll = el.scrollTop;
    const active = document.activeElement;
    const focused = el.contains(active) && active.matches(':focus-visible') ? active.dataset.k : null;
    clear(el,
      h('div.sec.sp-ready',
        h('div.sec-k', h('span', 'Ready check'), h('b.mono', `${passed} of ${view.ready.length}`)),
        h('h3', passed === view.ready.length ? 'Ready' : `${plural(view.ready.length - passed, 'line')} to fix`),
        h('div.meter', h('i', { style: { '--v': view.ready.length ? passed / view.ready.length : 0 } })),
        h('ul.sp-checks', [...view.ready].sort((a, b) => Number(a.pass) - Number(b.pass)).map((l) => readyRow(view, l, seat)))),
      view.record.brief?.concept ? null : handoffSection(view, seat),
      fileSection(data),
      h('div.sec-act',
        act ? h(`button.btn.wide${act.disabled ? '' : '.pri'}`, { type: 'button', disabled: act.disabled, data: { k: 'next', primary: '' }, onclick: () => act.run?.() },
          act.label, act.disabled ? null : h('kbd', `${modKey()} ⏎`)) : null,
        act && !act.disabled && !released(view.record.handoff) ? h('small', `You are ${s.me?.name ?? 'here'}, ${seatName(seat).toLowerCase()}`) : null));
    el.scrollTop = scroll;
    if (focused) el.querySelector(`[data-k="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }

  return { paint };
}

/** Asks the server to write the files. Resolves with the files, or throws its sentence. */
export const exportFiles = (ctx) => api.exportFeature(ctx.frame.projectId, ctx.frame.featureId);
