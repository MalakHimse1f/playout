// Ask → slice → Layout in the browser: keeping an Ask proposal, the Review addition dialog, the outcome editor,
// surface frames and the ready-check jumps. Registers through the Wave 1 seams; `registerCapabilitiesWeb()`
// runs once, at the first use (the Ask button calls it), so no shared boot file has to change.

import { holds } from '../../core/seats.js';
import * as C from '/core/capabilities.js';
import * as R from '/core/record.js';
import { isAgentTime } from '/core/sizing.js';
import { deviceName } from '/core/targets.js';
import { renderSurfaceForm, surfaceBounds } from '/kits/surfaces/render.js';
import { api, registerApi } from './api.js';
import { registerReadyJump } from './frame.js';
import { actions, getState, registerDeriveSelector } from './state.js';
import { dialog, h, toast } from './ui.js';

let registered = false;
const kitLoads = new Map(); // kit id → Promise<kit|null>

export function ensureCapabilityStyles() {
  if (typeof document === 'undefined' || !document.head) return;
  for (const href of ['/web/css/capabilities.css', '/web/css/kit-kinds.css']) {
    if (document.querySelector(`link[href="${href}"]`)) continue;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    document.head.append(link);
  }
}

/** Once: core checks and render extension, `api.capabilities`, `view.capabilities`, and the ready jumps. */
export function registerCapabilitiesWeb() {
  if (registered) return;
  registered = true;
  ensureCapabilityStyles();
  C.registerCapabilitiesCore();
  if (!api.capabilities) {
    registerApi('capabilities', ({ get, post, F }) => ({
      keep: (p, f, job, question) => post(`${F(p, f)}/ask-proposals`, { job, ...(question ? { question } : {}) }),
      surfaces: (p, f) => get(`${F(p, f)}/surfaces`),
    }));
  }
  registerDeriveSelector('capabilities', (record, settings) => ({
    active: C.activeAdditions(record, settings),
    proposals: R.askProposals(record),
    firstMissing: C.firstMissingOutcome(record, settings),
  }));
  const toOutcome = (ctx = {}) => {
    const s = ctx.state?.get?.() ?? getState();
    const missing = C.firstMissingOutcome(s.view?.record ?? s.feature?.record, s.project?.settings ?? {});
    ctx.go?.('layout');
    if (missing) setTimeout(() => describeOutcomeDialog(missing.proposal, missing.outcome), 60);
  };
  registerReadyJump('capability-outcomes', toOutcome);
  registerReadyJump('capability-surfaces', (ctx = {}) => ctx.go?.('layout'));
  const toReview = (ctx = {}) => {
    const s = ctx.state?.get?.() ?? getState();
    const active = C.activeAdditions(s.view?.record ?? s.feature?.record, s.project?.settings ?? {});
    const a = active.find((addition) => ctx.line?.id === 'capability-signoff' ? !addition.signed : addition.unknown.length);
    if (a) reviewAddition(a.proposal.id);
  };
  registerReadyJump('capability-signoff', toReview);
  registerReadyJump('capability-targets', toReview);
}

// ---------- reading ----------

const record = () => getState().feature?.record ?? null;
const settings = () => getState().project?.settings ?? {};
const seat = () => getState().me?.seat ?? null;
const isOwner = () => getState().me?.owner !== false;
const canAdd = () => holds(seat(), ['product', 'lead']);
const isEngineering = () => holds(seat(), ['engineering', 'lead']);

export const SUPPORT_WORDS = { available: 'Supported', conditional: 'With conditions', none: 'No equivalent', unknown: 'Not known yet' };

/** A surface kit by id, from the read route or the built-in files. Registered for pure measuring. */
export function loadSurfaceKit(id) {
  if (!id) return Promise.resolve(null);
  if (C.surfaceKit(id)) return Promise.resolve(C.surfaceKit(id));
  if (!kitLoads.has(id)) {
    kitLoads.set(id, fetch(`/kits/surfaces/${encodeURIComponent(id)}.json`).then((r) => (r.ok ? r.json() : null)).then((kit) => {
      if (kit) C.registerSurfaceKit(kit);
      return kit;
    }).catch(() => null));
  }
  return kitLoads.get(id);
}

/** The surfaces of the open feature: the server's measured projection, or a local one from the built-in kits. */
export async function loadSurfaces() {
  const s = getState();
  const rec = record();
  if (!rec) return { kits: {}, frames: [] };
  try {
    const reply = await api.capabilities.surfaces(s.project.id, s.feature.id);
    for (const k of Object.values(reply.kits ?? {})) if (k.kit) C.registerSurfaceKit(k.kit);
    return reply;
  } catch {
    const active = new Map(C.activeAdditions(rec, settings()).map((a) => [a.decision.id, a]));
    const frames = [];
    const kits = {};
    for (const inst of R.surfaceInstances(rec)) {
      const a = active.get(inst.subjectId);
      if (!a) continue;
      const kit = await loadSurfaceKit(inst.kitId);
      if (kit) kits[kit.id] = { id: kit.id, kit, status: 'built-in', draft: false };
      const row = a.rows.find((r) => r.target === inst.target);
      frames.push({ id: inst.id, subjectId: inst.subjectId, target: inst.target, form: inst.form, kitId: inst.kitId,
        measured: kit ? C.measureSurface(kit, inst.form, { content: C.surfaceContent(rec, inst), actions: row?.limits?.actions ?? [] }) : { ok: false, missing: true, issues: [{ kind: 'frame', text: `${deviceName(inst.target)} has no surface kit for "${inst.form}"` }] } });
    }
    return { kits, frames };
  }
}

/** One surface form drawn with its sample text at `scale` of its native size. */
export function surfaceFrame(kit, formId, content = {}, { scale = 1, state } = {}) {
  const copy = structuredClone(kit);
  const form = copy.forms.find((f) => f.id === formId);
  if (form) form.specimen = { ...(form.specimen ?? {}), title: content.title || form.name, value: content.value ?? '', caption: content.caption ?? '', bars: [] };
  const el = h('div.cp-sf', { attrs: { 'aria-hidden': 'true' } });
  el.innerHTML = renderSurfaceForm(copy, formId, { scale, state }); // the kit renderer escapes every value itself
  return el;
}

export const formSize = (kit, formId) => {
  const form = kit?.forms?.find((f) => f.id === formId);
  return form ? surfaceBounds(kit, form) : null;
};

// ---------- keeping an answer ----------

/** After a done Ask run with a proposal: keep it on the feature. Returns the proposal, or null. */
export async function keepProposal(project, feature, job, question) {
  registerCapabilitiesWeb();
  try {
    const reply = await api.capabilities.keep(project, feature, job, question);
    if (reply.created) actions.refreshFeature();
    return reply.proposal;
  } catch (error) {
    return { error: error.message };
  }
}

// ---------- the review dialog ----------

function targetTable(rows) {
  return h('div.cp-tt', { attrs: { role: 'table', 'aria-label': 'On each target' } },
    rows.map((r) => h('div.cp-tr', { attrs: { role: 'row' } },
      h('b', { attrs: { role: 'cell' } }, r.device, r.minOS ? h('small', `from ${r.minOS}`) : null),
      h(`span.cp-sup.${r.support}`, { attrs: { role: 'cell' } }, SUPPORT_WORDS[r.support]),
      h('span.cp-why', { attrs: { role: 'cell' } }, r.reason))));
}

function missingFrames(proposal, rows) {
  const refs = (proposal.kitRefs ?? []).filter((k) => k.kind === 'surfaces');
  const out = [];
  for (const inst of C.surfacesFor(proposal, rows)) {
    const kit = inst.kitId ? C.surfaceKit(inst.kitId) : null;
    if (!inst.kitId || (kit && !kit.forms.some((f) => f.id === inst.form))) out.push({ target: inst.target, form: inst.form });
  }
  if (!refs.length && rows.some((r) => C.supported(r) && r.forms.length)) return out.length ? out : rows.filter(C.supported).map((r) => ({ target: r.target, form: r.forms[0] }));
  return out;
}

export async function requestSurfaceKit() {
  if (!isOwner()) return toast('Only the person running Playout can ask for a new kit.', { quiet: true });
  const { createKitByKindDialog } = await import('./settings/kit-review.js');
  const s = getState();
  const go = async (kind, id) => {
    const { navigate } = await import('./app.js');
    navigate(`/p/${encodeURIComponent(s.project.id)}/settings/kits${id ? `?kit=${encodeURIComponent(id)}&kind=${kind}` : ''}`);
  };
  createKitByKindDialog({ project: () => getState().project, providers: () => getState().providers ?? [], showKit: (id, kind) => go(kind ?? 'surfaces', id), kitsChanged: () => {} },
    { kind: 'surfaces', onDone: (kind, id) => go(kind, id) });
}

/** Review addition: targets, behavior, required scenarios, cost and first-use sign-off, then Add to the current slice. */
export async function reviewAddition(proposalId) {
  registerCapabilitiesWeb();
  const rec = record();
  const proposal = rec && R.askProposals(rec).find((p) => p.id === proposalId);
  if (!proposal) return toast('That addition is no longer on this feature. Ask again.', { quiet: true });
  await Promise.all((proposal.kitRefs ?? []).filter((k) => k.kind === 'surfaces').map((k) => loadSurfaceKit(k.id)));
  const project = settings();
  const rows = C.compareTargets(proposal, rec, project);
  const decision = C.decisionFor(proposal, rows, { firstUse: !C.firstUseEstablished(proposal, project) });
  const add = decision.options[0];
  const active = C.additionActive(rec, proposal) && C.appliedFor(rec, proposal.key);
  const quote = active?.applied?.quote ?? C.quoteFor(rec, proposal, project);
  const outcomes = C.requiredOutcomes(rows).map((id) => C.OUTCOMES.find((o) => o.id === id));
  const absent = rows.filter((r) => r.support === 'none');
  const unknown = rows.filter((r) => r.support === 'unknown');
  const gaps = missingFrames(proposal, rows);
  const stale = proposal.base && proposal.base !== C.targetsBase(rec, project);
  const firstUse = add.flags.includes(C.FIRST_USE_FLAG);
  const signed = (rec.signoffs ?? []).some((s) => s.decision === decision.id && s.option === 'add' && s.flag === C.FIRST_USE_FLAG);

  // A corrected price is in the project's unit: minutes of one agent's time, or the team's own unit.
  const agentTime = isAgentTime(project.unit);
  const unitWord = agentTime ? 'min of agent time' : (project.unit ?? 'days');
  const current = rec.prices?.[`${decision.id}/add`]?.n ?? (agentTime ? quote.n : add.cost.n);
  const priceIn = h('input.in.cp-num', { type: 'number', min: '0', step: agentTime ? '1' : '0.5', value: String(agentTime ? Math.round(current) : current), attrs: { 'aria-label': `Corrected price in ${unitWord}` } });
  const whyIn = h('input.in', { attrs: { 'aria-label': 'Why this price', placeholder: 'Why this price' } });

  const body = h('div.cp-rv',
    stale ? h('p.cp-warn', 'The targets changed since this answer. Ask again for an answer that covers them.') : null,
    proposal.question ? h('p.cp-q', proposal.question) : null,
    h('section', h('h3', 'On each target'), targetTable(rows)),
    h('section', h('h3', 'What it does'), h('p', add.then)),
    h('section', h('h3', 'Scenarios it makes required'),
      h('ul.cp-req',
        outcomes.map((o) => h('li', h('b', o.label), h('span', `${o.when}.`))),
        absent.map((r) => h('li', h('b', `${r.device}, empty`), h('span', C.absentSentence(proposal, r)))),
        unknown.map((r) => h('li', h('b', `${r.device}, not known`), h('span', 'Engineering finds out before hand-off.'))))),
    h('section.cp-two',
      h('div', h('h3', 'Cost'), h('p.cp-cost', quote.label, quote.range ? h('small', quote.range) : null), h('small', 'Priced once. Outcome rows add nothing more.')),
      h('div', h('h3', 'First use'), h('p', firstUse ? (signed ? 'Signed off by engineering.' : 'New in this app. Engineering signs off before hand-off.') : 'The app already has this.'))),
    gaps.length ? h('section', h('h3', 'Frames'), h('p.cp-warn', `No frame for ${gaps.map((g) => `${g.form} on ${deviceName(g.target)}`).join(', ')}.`),
      isOwner() ? h('button.btn.sm', { type: 'button', onclick: () => requestSurfaceKit() }, 'Request surface kit') : h('small', 'The person running Playout can ask for a surface kit.')) : null,
    active && isEngineering() ? h('section', h('h3', 'Engineering'),
      h('div.cp-eng', priceIn, h('span.cp-unit', unitWord), whyIn, h('button.btn.sm', { type: 'button', onclick: async () => {
        const n = Number(priceIn.value);
        if (!Number.isFinite(n) || n < 0 || !whyIn.value.trim()) return toast('Give a price of zero or more and why.', { quiet: true });
        if (await actions.applyOp('reprice', decision.id, 'add', n, whyIn.value.trim())) toast('Price corrected.');
      } }, 'Save corrected price'))) : null,
    h('p.cp-foot', 'Answered with footing: ', proposal.footing, proposal.sources?.length ? `. Sources: ${proposal.sources.map((s) => s.title).join('; ')}` : '', '.'),
  );

  const actionsList = [{ label: 'Close' }];
  if (active) {
    if (firstUse && !signed && isEngineering()) actionsList.push({ label: 'Sign off first use', on: async () => (await actions.applyOp('signOff', decision.id, 'add', C.FIRST_USE_FLAG)) ? true : undefined });
    actionsList.push({ label: 'Open in Layout', primary: true, on: () => { openLayout(); return true; } });
  } else if (canAdd() && !stale) {
    actionsList.push({ label: `Add to slice ${R.sliceNumber(rec)}`, primary: true, on: async () => {
      const reply = await actions.applyOpChecked('addAskProposal', [proposal.id], { requestId: `add-${proposal.id}-${Date.now().toString(36)}` });
      if (!reply) return undefined;
      const missing = C.activeAdditions(reply.record, settings()).find((a) => a.proposal.id === proposal.id)?.missing.length ?? 0;
      toast(missing ? `Added to slice ${R.sliceNumber(reply.record)}. ${missing === 1 ? 'One outcome needs' : `${missing} outcomes need`} describing.` : `Added to slice ${R.sliceNumber(reply.record)}.`);
      return true;
    } });
  }
  return dialog({
    title: active ? `Addition in slice ${R.sliceNumber(rec)}` : 'Review addition',
    sub: decision.title,
    body: h('div', body, !active && !canAdd() ? h('p.cp-note', `Only product adds to the slice. Your seat is ${seat() ?? 'not chosen'}.`) : null),
    actions: actionsList,
    wide: true,
    cls: 'cp-dlg',
  });
}

function openLayout() {
  const s = getState();
  if (!s.project || !s.feature) return;
  import('./app.js').then(({ navigate }) => navigate(`/p/${encodeURIComponent(s.project.id)}/f/${encodeURIComponent(s.feature.id)}/layout`));
}

// ---------- describing an outcome ----------

/** Describe one required outcome: what happens, or a named platform reason it does not apply, with evidence. */
export function describeOutcomeDialog(proposalId, outcome) {
  registerCapabilitiesWeb();
  const rec = record();
  const proposal = rec && R.askProposals(rec).find((p) => p.id === proposalId);
  const row = proposal?.coverage?.[outcome];
  if (!row) return toast('That outcome is no longer required.', { quiet: true });
  const meta = C.OUTCOMES.find((o) => o.id === outcome);
  let mode = row.na ? 'na' : 'then';
  const then = h('textarea.ta', { rows: 3, value: row.then ?? '', attrs: { 'aria-label': 'Then', placeholder: 'What the app does', autofocus: '' } });
  const reason = h('input.in', { value: row.na?.reason ?? '', attrs: { 'aria-label': 'Platform reason', placeholder: 'The platform reason it does not apply' } });
  const source = h('input.in', { value: row.na?.source ?? '', attrs: { 'aria-label': 'Evidence', placeholder: 'Where that is documented' } });
  const happens = h('div.cp-f', h('label', 'Then'), then);
  const notHere = h('div.cp-f', h('label', 'Reason'), reason, h('label', 'Evidence'), source);
  const sayBtn = h('button', { type: 'button', onclick: () => setMode('then') }, 'Say what happens');
  const naBtn = h('button', { type: 'button', onclick: () => setMode('na') }, 'Does not apply');
  function setMode(next) {
    mode = next;
    happens.hidden = mode !== 'then';
    notHere.hidden = mode !== 'na';
    sayBtn.classList.toggle('on', mode === 'then');
    naBtn.classList.toggle('on', mode === 'na');
    sayBtn.setAttribute('aria-pressed', String(mode === 'then'));
    naBtn.setAttribute('aria-pressed', String(mode === 'na'));
  }
  setMode(mode);
  return dialog({
    title: meta.ask,
    sub: R.allDecisions(rec).find((d) => d.id === C.decisionIdFor(proposal.key))?.title ?? '',
    body: h('div.cp-ocf',
      h('dl.cp-gw', h('dt', 'Given'), h('dd', row.given), h('dt', 'When'), h('dd', row.when), h('dt', 'Targets'), h('dd', row.targets.map(deviceName).join(', '))),
      h('div.seg.cp-mode', { attrs: { role: 'group', 'aria-label': 'How to describe it' } }, sayBtn, naBtn),
      happens, notHere,
      row.suggested ? h('p.cp-note', 'Suggested by the agent. Saving makes it yours.') : null),
    actions: [{ label: 'Close' }, {
      label: 'Save outcome', primary: true, on: async (dlg) => {
        const input = mode === 'na' ? { na: { reason: reason.value, source: source.value } } : { then: then.value };
        if (mode === 'na' && (!reason.value.trim() || !source.value.trim())) return dlg.error('Name the reason and the evidence.');
        if (mode === 'then' && !then.value.trim()) return dlg.error('Say what the app does.');
        const done = await actions.applyOp('describeOutcome', proposal.id, outcome, input);
        if (done) toast(`${meta.label} saved.`);
        return done ? true : undefined;
      },
    }],
    cls: 'cp-dlg',
  });
}

