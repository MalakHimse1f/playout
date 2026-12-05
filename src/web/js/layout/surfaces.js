// "Outside the app" on the Layout board: for each addition from Ask in slice 1, its surface frames at native
// size (scaled together), a deliberately empty labeled cell per absent target, a lo-fi system permission
// sheet with one row per required outcome, and an inspector with the measured report of the frame picked.

import * as C from '/core/capabilities.js';
import { sliceNumber } from '/core/record.js';
import { deviceName } from '/core/targets.js';
import { SUPPORT_WORDS, describeOutcomeDialog, ensureCapabilityStyles, formSize, loadSurfaces, requestSurfaceKit, reviewAddition, surfaceFrame } from '../capabilities.js';
import { actions, getState } from '../state.js';
import { clear, h, toast } from '../ui.js';

const MAX_W = 230; // the widest frame fits this many px; every frame of an addition shares one scale

/**
 * createOutside({ onOpenScreen(screenId) }) → { el, update(data) }. `data` is the board's: { layout, view }.
 */
export function createOutside({ onOpenScreen } = {}) {
  ensureCapabilityStyles();
  const el = h('section.cp-out', { hidden: true, attrs: { 'aria-label': 'Outside the app' } });
  let sig = '';
  let picked = null; // surface id whose inspector is open
  let loaded = { kits: {}, frames: [] };
  let loading = null;
  let seenPrint = null; // the record fingerprint the frames were last loaded for

  async function refresh(data) {
    const run = loading = loadSurfaces();
    const got = await run;
    if (run !== loading) return;
    loaded = got;
    paint(data);
  }

  function update(data) {
    const record = data?.view?.record;
    const settings = getState().project?.settings ?? {};
    const active = record ? C.activeAdditions(record, settings) : [];
    el.hidden = !active.length;
    if (!active.length) { clear(el); sig = ''; return; }
    const next = JSON.stringify([data.view.fingerprint, settings.targets, picked, (data.layout?.screens ?? []).map((s) => s.id)]);
    if (next === sig) return;
    const fresh = seenPrint !== data.view.fingerprint;
    seenPrint = data.view.fingerprint;
    sig = next;
    paint(data);
    if (fresh || !loaded.frames.length) refresh(data);
  }

  function paint(data) {
    const record = data.view.record;
    const settings = getState().project?.settings ?? {};
    const active = C.activeAdditions(record, settings);
    clear(el,
      h('header.cp-oh', h('h2', 'Outside the app'), h('p', `Surfaces, permission outcomes and absent targets from additions in slice ${sliceNumber(record)}.`)),
      active.map((a) => addition(a, data)));
  }

  function addition(a, data) {
    const record = data.view.record;
    const frames = loaded.frames.filter((f) => f.subjectId === a.decision.id);
    const kitOf = (f) => loaded.kits[f.kitId]?.kit ?? C.surfaceKit(f.kitId);
    const sizes = frames.map((f) => formSize(kitOf(f), f.form)).filter(Boolean);
    const scale = Math.min(1, MAX_W / Math.max(1, ...sizes.map((s) => s.w)));
    const cells = [];
    for (const r of a.rows) {
      if (r.support === 'none') {
        cells.push(h('figure.cp-cell.empty', h('div.cp-blank', h('b', 'No equivalent'), h('span', C.absentSentence(a.proposal, r))), h('figcaption', h('b', r.device), h('span', 'Empty by decision'))));
        continue;
      }
      if (r.support === 'unknown') {
        cells.push(h('figure.cp-cell.empty', h('div.cp-blank', h('b', 'Not known yet'), h('span', 'Engineering finds out whether this target supports it.')), h('figcaption', h('b', r.device), h('span', SUPPORT_WORDS.unknown))));
        continue;
      }
      const mine = frames.filter((f) => f.target === r.target);
      if (!mine.length) {
        cells.push(h('figure.cp-cell.empty', h('div.cp-blank', h('b', 'No frame'), h('span', r.forms.length ? `No surface kit draws ${r.forms.join(', ')}.` : 'This answer named no surface form.'),
          getState().me?.owner !== false && r.forms.length ? h('button.btn.sm', { type: 'button', onclick: () => requestSurfaceKit() }, 'Request surface kit') : null),
        h('figcaption', h('b', r.device), h('span', SUPPORT_WORDS[r.support]))));
        continue;
      }
      for (const f of mine) {
        const kit = kitOf(f);
        const inst = record.surfaces?.find((s) => s.id === f.id) ?? {};
        const content = C.surfaceContent(record, inst);
        const form = kit?.forms?.find((x) => x.id === f.form);
        const status = f.measured?.missing ? 'No frame' : f.measured?.ok ? 'Fits' : `${f.measured.issues.length} ${f.measured.issues.length === 1 ? 'issue' : 'issues'}`;
        const draft = loaded.kits[f.kitId]?.draft;
        cells.push(h('figure.cp-cell', { class: { on: picked === f.id, warn: f.measured && !f.measured.ok } },
          h('button.cp-pick', {
            type: 'button', attrs: { 'aria-pressed': String(picked === f.id), 'aria-label': `${r.device}, ${form?.name ?? f.form}. ${status}. Inspect it` },
            onclick: () => { picked = picked === f.id ? null : f.id; sig = ''; update(data); },
          }, kit && form ? surfaceFrame(kit, f.form, content, { scale, state: inst.state }) : h('div.cp-blank', h('b', 'No frame'))),
          h('figcaption', h('b', r.device), h('span', [form?.name ?? f.form, f.measured?.frame ? `${f.measured.frame.w} × ${f.measured.frame.h} pt` : null].filter(Boolean).join(' · ')),
            h('em', status), draft ? h('i.tag', 'Draft kit') : null)));
      }
    }
    const pickedFrame = frames.find((f) => f.id === picked);
    return h('article.cp-add', { data: { decision: a.decision.id } },
      h('div.cp-ah', h('h3', a.decision.title),
        h('button.btn.sm.quiet', { type: 'button', onclick: () => reviewAddition(a.proposal.id) }, 'Review the addition')),
      h('div.cp-cells', cells),
      pickedFrame ? inspector(pickedFrame, kitOf(pickedFrame), record) : null,
      a.coverage.length ? permission(a, data) : null);
  }

  function inspector(f, kit, record) {
    const m = f.measured ?? {};
    const inst = record.surfaces?.find((s) => s.id === f.id) ?? {};
    const content = C.surfaceContent(record, inst);
    const title = h('input.in', { value: content.title ?? '', attrs: { 'aria-label': 'Title text', placeholder: 'Title' } });
    const value = h('input.in', { value: content.value ?? '', attrs: { 'aria-label': 'Value text', placeholder: 'Value' } });
    const caption = h('input.in', { value: content.caption ?? '', attrs: { 'aria-label': 'Caption text', placeholder: 'Caption' } });
    const actionWords = (items) => items.map((item) => item.replaceAll('-', ' ')).join(', ') || 'None';
    const rows = m.frame ? [
      ['Frame', `${m.frame.w} × ${m.frame.h} pt${m.frame.resizable ? `, resizes ${m.frame.minW} to ${m.frame.maxW} wide` : ', fixed'}`],
      ['Safe area', `${m.safe.t} ${m.safe.r} ${m.safe.b} ${m.safe.l} pt`],
      ['Text', `Needs ${Math.ceil(m.text.need)} pt of ${m.text.have} pt, at ${m.text.minText} pt or larger`],
      ['Tap areas', m.taps.length ? m.taps.map((t) => `${t.label} ${t.w} × ${t.h} pt${t.ok ? '' : ', too small'}`).join('; ') : 'None'],
      ['Allowed', actionWords(m.allowed)],
      ['Not allowed', actionWords(m.forbidden)],
    ] : [['Frame', 'No frame to measure']];
    return h('div.cp-insp', { attrs: { role: 'region', 'aria-label': 'Measured report' } },
      h('dl', rows.map(([k, v]) => [h('dt', k), h('dd', v)])),
      m.issues?.length ? h('ul.cp-issues', m.issues.map((i) => h('li', i.text))) : h('p.cp-ok', 'Fits at native size.'),
      h('div.cp-text', h('b', 'Sample text'), title, value, caption,
        h('button.btn.sm', { type: 'button', onclick: async () => {
          const done = await actions.applyOp('setSurfaceContent', f.id, { title: title.value, value: value.value, caption: caption.value });
          if (done) toast('Measured with this text.');
        } }, 'Measure this text')),
      kit ? h('p.cp-note', `${kit.name}. ${kit.sources?.length ? `Sources: ${kit.sources.join('; ')}.` : ''}`) : null);
  }

  function permission(a, data) {
    const screens = data.layout?.screens ?? [];
    const permissionName = a.rows.find((r) => r.limits?.permission)?.limits.permission ?? a.decision.title.toLowerCase();
    const appName = getState().project?.settings?.name ?? 'the app';
    const asks = C.needsPermission(a.rows);
    const screenFor = (c) => screens.find((s) => s.id === c.screen) ?? screens.find((s) => s.id === c.id) ?? null;
    return h('div.cp-perm',
      asks ? h('div.cp-sys', { attrs: { 'aria-label': 'System permission sheet, illustrative' } },
        h('div.cp-sheet', h('b', `Allow “${appName}” to read ${permissionName}?`), h('p', 'Your data is used to show this feature.'),
          h('div.cp-sysb', h('span', 'Don’t Allow'), h('span', 'Allow'))),
        h('small', 'Illustrative system wording. The operating system controls this prompt.')) : null,
      h('ol.cp-ocs', { attrs: { 'aria-label': 'Outcomes' } }, a.coverage.map((c) => {
        const meta = C.OUTCOMES.find((o) => o.id === c.outcome);
        const missing = !c.then?.trim() && !c.na;
        const screen = screenFor(c);
        return h('li.cp-oc', { class: { missing }, data: { outcome: c.outcome } },
          h('b', meta.label),
          h('span', missing ? 'Not described yet' : c.na ? `Does not apply. ${c.na.reason}` : `Then ${c.then.replace(/^then\s+/i, '')}`, h('small', c.targets.map(deviceName).join(', '))),
          h('div.cp-oca',
            screen && !missing ? h('button.btn.sm.quiet', { type: 'button', onclick: () => onOpenScreen?.(screen.id) }, `Open ${screen.name}`) : null,
            h(`button.btn.sm${missing ? '' : '.quiet'}`, { type: 'button', onclick: () => describeOutcomeDialog(a.proposal.id, c.outcome) }, missing ? meta.ask : `Change the ${meta.label.toLowerCase()} outcome`)));
      })));
  }

  return { el, update };
}
