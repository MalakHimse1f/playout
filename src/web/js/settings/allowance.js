// The allowance (spec 8.1) and pricing evidence (DESIGN.md section E):
// slice limit, ordered size scale, shipped actuals, external history import, and option price inspector.

import * as R from '/core/record.js';
import {
  DEFAULT_TSHIRT_SCALE,
  MAX_IMPORT_BYTES,
  derivePricingView,
  describeSignature,
  effectiveOptionCost,
  formatScaleMapping,
  isOrdinalUnitName,
  scaleSummaryFor,
  sumOnScale,
  validateScale,
} from '/core/pricing.js';
import { api, newRequestId, registerApi } from '../api.js';
import { actions } from '../state.js';
import { disclosure } from '../controls.js';
import { clear, dialog, h, icon, plural, toast } from '../ui.js';
import { ensurePricingCss, evidenceView } from './history.js';
import { fileText, read } from './model.js';
import { basisProblem, canChangeAllowance, stampOf } from './rules.js';
import { featureRecords, totalsOn } from './records.js';
import { note, reflect, repaint, row, sectionBox, segmented, stepper } from './parts.js';
import { registerDeriveSelector } from '../state.js';

const ROUTES = [
  { id: 'words', name: 'The team’s own words', what: 'Three questions. Nothing to connect.' },
  { id: 'preset', name: 'A preset', what: 'A starting number by how the team works.' },
  { id: 'history', name: 'The team’s history', what: 'Use completed slices and their first reviews from the past 90 days.' },
];

// Starting numbers, in days. A preset is marked as one until a person puts it in their own words.
const PRESETS = [
  { id: 'sprint', name: 'Two-week sprint', n: 8, inflight: 2, what: 'About what one person finishes in a sprint with room for review.' },
  { id: 'flow', name: 'Continuous small batches', n: 3, inflight: 2, what: 'Slices small enough to review the same day.' },
  { id: 'appetite', name: 'Fixed appetite', n: 10, inflight: 1, what: 'Two weeks on one thing, cut to fit.' },
];

const UNITS = ['days', 'points', 'hours'];

let pricingWebRegistered = false;

/** Registers Wave 2 Pricing client API (`api.pricing`) and `view.pricing` selector. Idempotent. */
export function registerPricingWeb() {
  if (pricingWebRegistered) return;
  pricingWebRegistered = true;
  if (!api.pricing) {
    registerApi('pricing', ({ get, post, P, newRequestId: mkReqId }) => ({
      examples: (p, { signatureId, feature, decision, option } = {}) => {
        const q = new URLSearchParams();
        if (signatureId) q.set('signatureId', signatureId);
        if (feature) q.set('feature', feature);
        if (decision) q.set('decision', decision);
        if (option) q.set('option', option);
        const qs = q.toString();
        return get(`${P(p)}/pricing/examples${qs ? `?${qs}` : ''}`);
      },
      previewImport: (p, payload) => post(`${P(p)}/pricing/import`, { ...payload, preview: true }),
      commitImport: (p, payload, { base, requestId } = {}) => post(`${P(p)}/pricing/import`, {
        ...payload,
        preview: false,
        ...(base ? { base } : {}),
        requestId: requestId ?? mkReqId('imp'),
      }),
      recordActual: (p, f, { releaseId, orderId = null, amount, unit, shipDate, evidence, base, requestId }) =>
        api.op(p, f, 'recordActual', [releaseId, orderId, amount, unit, shipDate, evidence], {
          base,
          requestId: requestId ?? mkReqId('act'),
        }),
      refreshEstimate: (p, f, { decisionId, optionId, base, requestId }) =>
        api.op(p, f, 'refreshEstimate', [decisionId, optionId], {
          base,
          requestId: requestId ?? mkReqId('est'),
        }),
    }));
  }
  registerDeriveSelector('pricing', derivePricingView);
}

registerPricingWeb();

const todayIso = () => new Date().toLocaleDateString('en-CA');

function nextScaleRev(previous) {
  const n = Number(previous?.rev);
  return Number.isInteger(n) && n >= 1 ? String(n + 1) : '1';
}

// ---------- reusable widgets for Wave 4 wiring (top bar, Scope, Decide, Backlog) ----------

/**
 * Accessible size badge showing "M of L" (or numeric total when no scale is active),
 * revealing numeric totals, limits, and scale mapping on focus and hover.
 */
export function scaleBadge({ record, settings }) {
  ensurePricingCss();
  const s = scaleSummaryFor(record, settings);
  return h(`span.pr-scale-badge${s.over ? '.over' : ''}`, {
    tabindex: '0',
    title: s.focusDetail,
    attrs: { 'aria-label': `${s.summaryLabel}. ${s.focusDetail}` },
  }, s.summaryLabel);
}

/**
 * Plain form dialog for Backlog -> released order or slice -> Record actual (no agent).
 * Preserves user input on error so engineering can retry without losing notes.
 */
export function recordActualDialog({ projectId, featureId, featureTitle, record, orderId = null, existing = null, onSaved }) {
  ensurePricingCss();
  const snap = R.handoffSnapshot(record);
  const unit = snap?.pricing?.unit ?? 'points';
  const scale = snap?.pricing?.scale ?? null;
  const releaseId = record?.handoff?.version ?? '';
  const planned = orderId
    ? (record.stage?.plan?.orders?.find((o) => o.id === orderId)?.est ?? snap?.pricing?.slice1 ?? null)
    : (snap?.pricing?.slice1 ?? null);
  const draft = {
    amount: existing ? String(existing.actual ?? existing.amount) : (planned != null ? String(planned) : ''),
    shipDate: existing?.shipDate ?? todayIso(),
    evidence: existing?.evidence ?? '',
    requestId: newRequestId('actual'),
  };
  let errorEl;

  const amountInput = h('input.in', {
    type: 'number',
    min: 0,
    max: 10000,
    step: '0.5',
    value: draft.amount,
    data: { k: 'actual-amount' },
    attrs: { 'aria-label': `Actual effort in ${unit}` },
  });
  amountInput.addEventListener('input', () => { draft.amount = amountInput.value; });

  const dateInput = h('input.in', {
    type: 'date',
    value: draft.shipDate,
    data: { k: 'actual-date' },
    attrs: { 'aria-label': 'Ship date' },
  });
  dateInput.addEventListener('input', () => { draft.shipDate = dateInput.value; });

  const evidenceInput = h('textarea.ta', {
    rows: 2,
    value: draft.evidence,
    data: { k: 'actual-evidence' },
    attrs: { 'aria-label': 'Evidence or reason', placeholder: 'Shipped order WO-09, PR link, or short reason.' },
  });
  evidenceInput.addEventListener('input', () => { draft.evidence = evidenceInput.value; });

  const bandButtons = scale?.bands?.length
    ? h('div.chips', scale.bands.map((b) => h('button.chip', {
      type: 'button',
      onclick: () => {
        draft.amount = String(b.max);
        amountInput.value = String(b.max);
      },
    }, `${b.label} (${b.max})`)))
    : null;

  errorEl = h('p.hs-error', { attrs: { role: 'alert' } });
  const plannedText = planned != null
    ? `${scale ? `${R.formatSize(planned, { unit, scale })} (${planned} ${unit})` : `${planned} ${unit}`} planned at hand-off.`
    : `Unit frozen at hand-off: ${unit}.`;

  return dialog({
    title: existing ? 'Correct actual effort' : 'Record actual effort',
    sub: `${featureTitle || record.title || featureId}${orderId ? ` · order ${orderId}` : ' · slice 1'}. ${plannedText}`,
    body: h('div.pr-form',
      h('label', `Actual effort (${unit})`, amountInput, bandButtons ? h('small', 'Or pick a scale band:') : null, bandButtons),
      h('label', 'Ship date', dateInput),
      h('label', 'Evidence or reason', evidenceInput),
      errorEl),
    actions: [
      { label: 'Cancel', on: (d) => d.close() },
      {
        label: existing ? 'Save correction' : 'Save actual',
        primary: true,
        on: async (d) => {
          errorEl.textContent = '';
          const n = Number(draft.amount);
          if (!draft.amount.trim() || !Number.isFinite(n) || n < 0) {
            errorEl.textContent = 'Enter a number of zero or more.';
            amountInput.focus();
            return;
          }
          if (!draft.shipDate.trim()) {
            errorEl.textContent = 'Enter the ship date.';
            dateInput.focus();
            return;
          }
          if (!draft.evidence.trim()) {
            errorEl.textContent = 'Say what the actual effort rests on.';
            evidenceInput.focus();
            return;
          }
          try {
            const fresh = await api.feature(projectId, featureId);
            const res = await api.pricing.recordActual(projectId, featureId, {
              releaseId: fresh.record.handoff?.version ?? releaseId,
              orderId,
              amount: n,
              unit,
              shipDate: draft.shipDate.trim(),
              evidence: draft.evidence.trim(),
              base: fresh.fingerprint,
              requestId: draft.requestId,
            });
            d.close();
            toast('Actual saved. Comparable estimates include this example.', { quiet: true });
            onSaved?.(res);
          } catch (error) {
            errorEl.textContent = error.message;
          }
        },
      },
    ],
  });
}

/**
 * Pattern C price inspector for an option in Decide (AGENT-HELP.md section 5 E).
 * Shows frozen price, work signature, confidence, comparable examples, and inline Refresh estimate before/after.
 */
export function priceInspectorBlock({ projectId, featureId, record, decision, option, settings, me, onUpdated }) {
  ensurePricingCss();
  const root = h('div.pr-inspector');
  const scale = R.priceScaleFor(record, settings);
  const unit = R.handoffSnapshot(record)?.pricing?.unit ?? settings.unit ?? 'days';
  const editable = !record.handoff && ['engineering', 'lead'].includes(me?.seat);
  const key = `${decision.id}/${option.id}`;
  const hasDirect = Boolean(record.prices?.[key]);
  let loading = false;
  let applying = false;
  let error = null;
  let proposal = null; // response from GET /pricing/examples?feature=...
  let reqId = null;

  async function loadSuggestion() {
    loading = true;
    error = null;
    paint();
    try {
      proposal = await api.pricing.examples(projectId, { feature: featureId, decision: decision.id, option: option.id });
      reqId = newRequestId('refresh');
    } catch (err) {
      error = err.message;
    } finally {
      loading = false;
      paint();
    }
  }

  async function applySuggestion() {
    if (!proposal || applying) return;
    applying = true;
    error = null;
    paint();
    try {
      const fresh = await api.feature(projectId, featureId);
      const res = await api.pricing.refreshEstimate(projectId, featureId, {
        decisionId: decision.id,
        optionId: option.id,
        base: fresh.fingerprint,
        requestId: reqId ?? newRequestId('refresh'),
      });
      proposal = null;
      toast('Estimate updated from team evidence.', { quiet: true });
      onUpdated?.(res);
    } catch (err) {
      error = err.message;
    } finally {
      applying = false;
      paint();
    }
  }

  function paint() {
    const eff = effectiveOptionCost(record, decision, option);
    const derived = derivePricingView(record, settings).options[key];
    const currentLabel = scale ? `${R.formatSize(eff.n, { unit, scale })} (${eff.n} ${unit})` : `${eff.n} ${unit}`;
    const rangeText = eff.lo !== eff.hi ? `Range ${eff.lo} to ${eff.hi} ${unit}` : null;
    const confidenceLabel = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' }[eff.confidence ?? 'low'];
    const sug = proposal?.suggestion;

    clear(root,
      h('div.pr-card-h',
        h('b', `Price: ${currentLabel}`),
        h('span.pr-tag', confidenceLabel)),
      rangeText ? h('small.hs-muted', rangeText) : null,
      eff.basis ? h('p', eff.basis) : null,
      derived?.signature ? h('small.hs-muted', `Signature: ${describeSignature(derived.signature)}`) : null,
      hasDirect ? h('small.hs-muted', `Direct engineering price by ${record.prices[key].by}. This wins over historical averages.`) : null,
      error ? h('p.hs-error', { attrs: { role: 'alert' } }, error) : null,
      !proposal && editable && !hasDirect ? h('div.hs-actions',
        h('button.btn.sm', { type: 'button', disabled: loading, onclick: loadSuggestion }, loading ? 'Checking examples…' : 'Refresh estimate')) : null,
      proposal && sug ? h('div.pr-refresh',
        h('p.hs-cap', 'Refresh estimate · Before and after'),
        h('div.pr-ba',
          h('div', h('small', 'Current frozen estimate'), h('strong', currentLabel)),
          h('div', h('small', 'Suggested from evidence'), h('strong', scale ? `${sug.label} (${sug.n} ${sug.unit})` : `${sug.n} ${sug.unit}`))),
        sug.reprice ? h('p', `Base correction by ${sug.reprice.by} on ${sug.reprice.featureTitle}: ${sug.reprice.n} ${sug.reprice.unit}.`) : null,
        sug.examples?.length
          ? h('div.pr-row-list', sug.examples.map((ex) => h('div.pr-item',
            h('div.pr-item-main',
              h('b', `Like ${ex.featureTitle}: planned ${ex.planned}, took ${ex.actual} ${ex.unit}`),
              h('small', `${ex.shipDate} · ${ex.evidence}`)),
            h('a.lk', { href: `/p/${encodeURIComponent(projectId)}/f/${encodeURIComponent(ex.featureId)}/spec` }, 'Open'))))
          : h('p.hs-muted', 'No direct shipped comparison found yet. Confidence stays low.'),
        sug.missingActuals?.length ? h('small.hs-muted', `${plural(sug.missingActuals.length, 'shipped slice')} still show Actual not recorded.`) : null,
        sug.mixedBundles?.length ? h('small.hs-muted', `${plural(sug.mixedBundles.length, 'mixed-work slice bundle')} excluded from single-option residuals.`) : null,
        h('div.hs-actions',
          h('button.btn.sm.pri', { type: 'button', disabled: applying, onclick: applySuggestion }, applying ? 'Applying…' : 'Use this estimate'),
          h('button.btn.sm', { type: 'button', disabled: applying, onclick: () => { proposal = null; error = null; paint(); } }, 'Keep current'))) : null);
  }

  paint();
  return root;
}

// ---------- Settings -> Allowance section ----------

export function allowanceSection(ctx) {
  ensurePricingCss();
  const { el, body } = sectionBox({ id: 'allowance', title: 'Allowance', file: 'playout.json', lead: 'The biggest slice engineering takes in one hand-off. Scope cuts to fit it; the ready check holds to it.' });
  const draft = () => ctx.drafts().settings;
  const answers = { unit: '', biggest: '', open: '' };
  let asked = null; // the route whose helper is open
  let history, fetching = false, historyError, loadedRevision;
  let pricingData = null, pricingLoading = false, pricingError = null, pricingRevision = null;
  let scaleMode = null; // null = follow saved; 'numeric' | 'scale'
  let scaleDraftBands = null;
  let scaleBasis = '';
  let scaleSaving = false;
  let scaleError = null;
  let importText = '';
  let importSource = 'Tracker + source control export';
  let importPreview = null;
  let importBusy = false;
  let importError = null;
  let importReqId = null;

  const banner = h('div');
  const big = h('div.al-big');
  const unitBox = h('div.sx-inline');
  const unitWarn = h('small.hs-error', { attrs: { 'aria-live': 'polite' } });
  const other = h('input.in.al-other', { data: { k: 'al-unit-other' }, attrs: { 'aria-label': 'Your unit', placeholder: 'Another unit' } });
  other.addEventListener('change', () => {
    const val = other.value.trim();
    if (!val) return;
    if (isOrdinalUnitName(val)) {
      unitWarn.textContent = 'Clothing sizes need a numeric base unit such as points. Turn on Ordered scale below instead.';
      return;
    }
    unitWarn.textContent = '';
    set(['unit'], val);
  });
  const basis = h('textarea.ta.al-basis', { rows: 2, attrs: { 'aria-label': 'Basis', placeholder: 'What the number is based on, in a sentence.' } });
  const basisError = h('small.hs-error', { attrs: { 'aria-live': 'polite' } });
  basis.addEventListener('input', () => set(['allowance', 'basis'], basis.value));
  const routes = h('div.al-routes', { attrs: { role: 'group', 'aria-label': 'How the number is arrived at' } });
  const helper = h('div');
  const scaleHost = h('div');
  const evidenceHost = h('div');
  const importHost = h('div');
  const tried = h('div');

  body.append(
    banner,
    big,
    row('Unit', 'What the team estimates in. Option prices are read in it.', h('div', unitBox, unitWarn)),
    row('Basis', 'The reason is saved beside your name.', h('div', basis, basisError,
      h('a.lk.al-history-link', { href: ctx.href('allowance-history') }, 'Allowance history'))),
    h('div.sx-sub', 'Arrive at the number'),
    routes, helper,
    h('div.sx-sub', 'Size scale'),
    scaleHost,
    h('div.sx-sub', 'Pricing evidence and shipped actuals'),
    evidenceHost,
    importHost,
    tried);

  /** Every change of the allowance carries who and when. */
  function stamp(edit) {
    const mark = stampOf(draft().base, draft().now, ctx.me()?.name, todayIso());
    for (const [key, value] of Object.entries(mark)) edit(['allowance', key], value);
  }
  const apply = (fn) => draft().edit((write) => { fn(write); stamp(write); });
  const set = (path, value) => apply((write) => write(path, value));

  function useWords() {
    const n = Number(answers.biggest), open = Number(answers.open);
    const unit = answers.unit.trim();
    if (!unit || isOrdinalUnitName(unit)) {
      unitWarn.textContent = isOrdinalUnitName(unit) ? 'Pick a numeric unit such as points, then set an ordered scale below.' : '';
      helper.querySelector('[data-k="q-unit"]')?.focus();
      return;
    }
    if (!(n > 0)) { helper.querySelector('[data-k="q-biggest"]')?.focus(); return; }
    if (!Number.isInteger(open) || open < 1 || open > 9) { helper.querySelector('[data-k="q-open"]')?.focus(); return; }
    asked = null;
    draft().review = null;
    draft().evidence = { answers: [unit, `${answers.biggest} ${unit}`, plural(open, 'piece')] };
    apply((write) => {
      write(['unit'], unit);
      write(['allowance', 'n'], n);
      write(['allowance', 'route'], 'words');
      write(['allowance', 'basis'], `The biggest piece we take in one go without splitting it: ${n} ${unit}.${open > 0 ? ` One engineer has ${plural(open, 'piece')} open at once.` : ''}`);
      if (open > 0) write(['playbook', 'inflight'], Math.min(9, Math.round(open)));
    });
  }

  function usePreset(p) {
    asked = null;
    draft().review = null;
    draft().evidence = { preset: p.name, proposed: p.n };
    apply((write) => {
      write(['unit'], 'days');
      write(['allowance', 'n'], p.n);
      write(['allowance', 'route'], 'preset');
      write(['allowance', 'basis'], `A preset for ${p.name.toLowerCase()}, not yet our own.`);
      write(['playbook', 'inflight'], p.inflight);
    });
  }

  async function loadEvidence() {
    if (fetching) return;
    fetching = true;
    historyError = null;
    loadedRevision = ctx.project().revision;
    sync();
    try { history = (await api.history(ctx.project().id, { filter: 'allowance' })).evidence; }
    catch (error) { historyError = error.message; }
    finally { fetching = false; sync(); }
  }

  async function loadPricingEvidence() {
    if (pricingLoading) return;
    pricingLoading = true;
    pricingError = null;
    pricingRevision = ctx.project().revision;
    paintEvidence();
    try {
      pricingData = await api.pricing.examples(ctx.project().id);
    } catch (error) {
      pricingError = error.message;
    } finally {
      pricingLoading = false;
      paintEvidence();
    }
  }

  function useHistory() {
    asked = null;
    draft().review = null;
    draft().evidence = history;
    apply((write) => {
      write(['allowance', 'n'], history.proposed);
      write(['allowance', 'route'], 'history');
      write(['allowance', 'basis'], '');
    });
    basis.focus();
  }

  function question(key, label, props) {
    const input = h('input.in', { value: answers[key], data: { k: `q-${key}` }, ...props });
    input.addEventListener('input', () => { answers[key] = input.value; });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); useWords(); } });
    return h('label.al-q', h('span', label), input);
  }

  async function saveScaleConfig() {
    const project = ctx.project();
    const baseSettings = project.settings;
    const unit = draft().now.unit ?? baseSettings.unit ?? 'points';
    scaleError = null;
    const enabled = scaleMode === 'scale';
    if (enabled && isOrdinalUnitName(unit)) {
      scaleError = 'Pick a numeric base unit such as points before enabling an ordered scale.';
      paintScale();
      return;
    }
    const candidateScale = enabled ? {
      id: baseSettings.playbook?.scale?.id ?? 'tshirt',
      rev: nextScaleRev(baseSettings.playbook?.scale),
      name: baseSettings.playbook?.scale?.name ?? 'T-shirt sizes',
      baseUnit: unit,
      bands: (scaleDraftBands ?? DEFAULT_TSHIRT_SCALE.bands).map((b) => ({ label: String(b.label ?? '').trim(), max: Number(b.max) })),
    } : undefined;
    if (enabled) {
      const checked = validateScale(candidateScale, unit);
      if (!checked.ok) {
        scaleError = checked.errors[0];
        paintScale();
        return;
      }
    }
    const reason = scaleBasis.trim();
    if (!reason) {
      scaleError = 'Say in a sentence why the team is setting or changing this scale.';
      paintScale();
      return;
    }
    scaleSaving = true;
    paintScale();
    try {
      const fresh = await api.project(project.id);
      const next = structuredClone(fresh.settings);
      next.unit = unit;
      next.allowance = {
        ...next.allowance,
        basis: reason,
        by: ctx.me()?.name ?? next.allowance?.by,
        on: todayIso(),
      };
      delete next.allowance.default;
      next.playbook = { ...next.playbook };
      if (enabled) next.playbook.scale = validateScale(candidateScale, unit).scale;
      else delete next.playbook.scale;
      await api.writeProjectFile(project.id, 'playout.json', fileText(next), {
        base: fresh.revision,
        note: reason,
        requestId: newRequestId('scale'),
      });
      scaleMode = null;
      scaleDraftBands = null;
      scaleBasis = '';
      await actions.openProject(project.id, { quiet: true });
      await loadPricingEvidence();
      toast('Size scale saved. Older hand-offs keep their original scale.', { quiet: true });
    } catch (error) {
      scaleError = error.message;
    } finally {
      scaleSaving = false;
      paintScale();
    }
  }

  function paintScale() {
    const project = ctx.project();
    const now = draft().now;
    const savedScale = project.settings.playbook?.scale ?? null;
    const unit = now.unit ?? project.settings.unit ?? 'days';
    const me = ctx.me();
    const canEdit = canChangeAllowance(me);
    const activeMode = scaleMode ?? (savedScale ? 'scale' : 'numeric');
    const bands = scaleDraftBands ?? (savedScale?.bands ? savedScale.bands.map((b) => ({ ...b })) : DEFAULT_TSHIRT_SCALE.bands.map((b) => ({ ...b })));
    const activeScale = activeMode === 'scale' ? { ...DEFAULT_TSHIRT_SCALE, ...(savedScale ?? {}), baseUnit: unit, bands } : null;
    const previewCheck = activeScale ? validateScale(activeScale, unit) : { ok: true, errors: [] };
    const limitN = now.allowance?.n ?? project.settings.allowance?.n;
    const limitBand = previewCheck.ok && activeScale && limitN != null ? R.formatSize(limitN, { unit, scale: previewCheck.scale }) : null;
    const sample1 = previewCheck.ok && activeScale && activeScale.bands.length >= 2
      ? sumOnScale([activeScale.bands[1].label, activeScale.bands[1].label], { unit, scale: previewCheck.scale }) : null;
    const sample2 = previewCheck.ok && activeScale && activeScale.bands.length >= 4
      ? sumOnScale([activeScale.bands[3].label, activeScale.bands[0].label], { unit, scale: previewCheck.scale, allowance: limitN }) : null;

    const dirty = (activeMode === 'scale') !== Boolean(savedScale)
      || (activeMode === 'scale' && JSON.stringify(bands) !== JSON.stringify(savedScale?.bands ?? []));

    repaint(scaleHost,
      h('div.pr-scale-box',
        h('div.sx-inline',
          segmented('pr-scale-mode', 'Size scale mode', [
            { id: 'numeric', name: 'Numeric only', disabled: !canEdit },
            { id: 'scale', name: 'Ordered scale (T-shirt)', disabled: !canEdit },
          ], activeMode, (id) => {
            scaleMode = id;
            if (id === 'scale' && !scaleDraftBands) scaleDraftBands = bands.map((b) => ({ ...b }));
            scaleError = null;
            paintScale();
          }),
          savedScale ? h('span.pr-tag', `rev ${savedScale.rev}`) : null),
        activeMode === 'numeric'
          ? h('p.sx-quiet', `Slices and options are counted directly in ${unit}. Turn on an ordered scale to label totals as XS, S, M, L, XL backed by numeric upper bounds.`)
          : [
            h('p.sx-quiet', `Each label maps to an explicit numeric upper bound in ${unit}. Estimates sum numerically first, then read by the smallest fitting band.`),
            h('div.pr-bands', bands.map((band, idx) => h('div.pr-band',
              h('div.pr-band-top',
                h('input.in', {
                  value: band.label,
                  disabled: !canEdit,
                  data: { k: `band-label-${idx}` },
                  attrs: { 'aria-label': `Band ${idx + 1} label`, maxlength: 16 },
                  oninput: (e) => {
                    scaleDraftBands = bands.map((b, i) => (i === idx ? { ...b, label: e.target.value } : b));
                    paintScale();
                  },
                }),
                canEdit && bands.length > 2 ? h('button.pb-x', {
                  type: 'button',
                  title: `Remove ${band.label || 'band'}`,
                  attrs: { 'aria-label': `Remove band ${idx + 1}` },
                  onclick: () => {
                    scaleDraftBands = bands.filter((_, i) => i !== idx);
                    paintScale();
                  },
                }, icon('x')) : null),
              h('div.pr-band-max',
                h('span', '<='),
                h('input.in', {
                  type: 'number',
                  min: 0.5,
                  step: '0.5',
                  value: band.max,
                  disabled: !canEdit,
                  data: { k: `band-max-${idx}` },
                  attrs: { 'aria-label': `Max ${unit} for ${band.label || idx + 1}` },
                  oninput: (e) => {
                    scaleDraftBands = bands.map((b, i) => (i === idx ? { ...b, max: Number(e.target.value) } : b));
                    paintScale();
                  },
                }),
                h('span', unit))))),
            canEdit ? h('div.hs-actions',
              h('button.btn.sm', {
                type: 'button',
                onclick: () => {
                  const last = Number(bands.at(-1)?.max ?? 8);
                  scaleDraftBands = [...bands, { label: `B${bands.length + 1}`, max: last + 5 }];
                  paintScale();
                },
              }, 'Add band'),
              h('button.btn.sm', {
                type: 'button',
                onclick: () => {
                  scaleDraftBands = DEFAULT_TSHIRT_SCALE.bands.map((b) => ({ ...b }));
                  paintScale();
                },
              }, 'Reset XS to XL')) : null,
            previewCheck.ok
              ? h('div.pr-scale-legend',
                limitBand ? h('span.pr-scale-badge', `Allowance: ${limitBand} (${limitN} ${unit})`) : null,
                sample1 ? h('span', `${bands[1].label} + ${bands[1].label} = ${sample1.label} (${sample1.total} ${unit})`) : null,
                sample2 ? h('span', `${bands[3].label} + ${bands[0].label} = ${sample2.label} (${sample2.total} ${unit}${sample2.over ? `, over ${limitBand}` : ''})`) : null)
              : h('p.hs-error', { attrs: { role: 'alert' } }, previewCheck.errors[0]),
          ],
        canEdit && dirty ? h('div.pr-form',
          h('label', 'Basis for scale change',
            h('input.in', {
              value: scaleBasis,
              data: { k: 'pr-scale-basis' },
              attrs: { placeholder: 'Example: Adopt T-shirt bands mapped to points.' },
              oninput: (e) => { scaleBasis = e.target.value; },
            })),
          scaleError ? h('p.hs-error', { attrs: { role: 'alert' } }, scaleError) : null,
          h('div.hs-actions',
            h('button.btn.sm.pri', { type: 'button', disabled: scaleSaving || !previewCheck.ok, onclick: saveScaleConfig }, scaleSaving ? 'Saving scale…' : 'Save scale'),
            h('button.btn.sm', { type: 'button', disabled: scaleSaving, onclick: () => { scaleMode = null; scaleDraftBands = null; scaleBasis = ''; scaleError = null; paintScale(); } }, 'Cancel'))) : null,
        !canEdit && scaleError ? h('p.hs-error', { attrs: { role: 'alert' } }, scaleError) : null));
  }

  async function openActualFor(item) {
    try {
      const res = await api.feature(ctx.project().id, item.featureId);
      recordActualDialog({
        projectId: ctx.project().id,
        featureId: item.featureId,
        featureTitle: item.featureTitle,
        record: res.record,
        orderId: item.orderId ?? null,
        existing: item.actual != null ? item : null,
        onSaved: () => loadPricingEvidence(),
      });
    } catch (error) {
      toast(error.message, { quiet: true });
    }
  }

  function paintEvidence() {
    const project = ctx.project();
    const canRecord = canChangeAllowance(ctx.me());
    const scale = project.settings.playbook?.scale ?? null;
    if (pricingLoading && !pricingData) {
      return repaint(evidenceHost, h('div.pr-block', h('p.sx-quiet', { attrs: { role: 'status' } }, 'Loading pricing evidence…')));
    }
    if (pricingError) {
      return repaint(evidenceHost, h('div.pr-block',
        h('p.hs-error', { attrs: { role: 'alert' } }, pricingError),
        h('div.hs-actions', h('button.btn.sm', { type: 'button', onclick: loadPricingEvidence }, 'Retry pricing evidence'))));
    }
    if (!pricingData) return repaint(evidenceHost);

    const actuals = pricingData.examples ?? [];
    const missing = pricingData.missingActuals ?? [];
    const mixed = pricingData.mixedBundles ?? [];
    const reprices = pricingData.reprices ?? [];
    const fmt = (n, u) => (scale && u === (scale.baseUnit ?? u) ? `${R.formatSize(n, { unit: u, scale })} (${n} ${u})` : `${n} ${u}`);

    repaint(evidenceHost,
      h('div.pr-block',
        actuals.length ? h('div.pr-grid', actuals.map((item) => h('div.pr-card',
          h('div.pr-card-h',
            h('a.lk', { href: `/p/${encodeURIComponent(project.id)}/f/${encodeURIComponent(item.featureId)}/backlog` }, item.featureTitle),
            h('span.pr-tag', 'Shipped')),
          h('div.pr-metrics',
            h('div.pr-metric', h('small', 'At hand-off'), h('strong', item.planned != null ? fmt(item.planned, item.unit) : 'Unknown')),
            h('div.pr-metric', h('small', 'Actual effort'), h('strong', fmt(item.actual, item.unit)))),
          item.signature ? h('small.hs-muted', `Comparable work: ${describeSignature(item.signature)}`) : null,
          h('small.hs-muted', `${item.shipDate} · Recorded by ${item.by}: ${item.evidence}`),
          canRecord ? h('div.hs-actions', h('button.btn.sm', { type: 'button', onclick: () => openActualFor(item) }, 'Correct actual')) : null))) : null,

        missing.length ? h('div.pr-row-list',
          h('p.hs-cap', 'Shipped slices awaiting actuals'),
          missing.map((item) => h('div.pr-item',
            h('div.pr-item-main',
              h('b', item.featureTitle, h('span.pr-tag', 'Actual not recorded')),
              h('small', `At hand-off: ${item.planned != null ? fmt(item.planned, item.unit) : 'Unknown'}${item.mixed ? ' · Mixed-work slice' : ''}`)),
            canRecord ? h('button.btn.sm.pri', { type: 'button', onclick: () => openActualFor(item) }, 'Record actual') : null))) : null,

        mixed.length ? h('div.pr-row-list',
          h('p.hs-cap', 'Mixed-work bundles (context only)'),
          mixed.map((item) => h('div.pr-item',
            h('div.pr-item-main',
              h('b', item.featureTitle, h('span.pr-tag', 'Mixed bundle')),
              h('small', `Planned ${item.planned ?? 'unknown'}, took ${item.actual} ${item.unit} (${item.shipDate}). Never allotted to individual options.`)),
            canRecord ? h('button.btn.sm', { type: 'button', onclick: () => openActualFor(item) }, 'Correct actual') : null))) : null,

        reprices.length ? h('div.pr-row-list',
          h('p.hs-cap', 'Engineering base-price corrections'),
          reprices.map((item) => h('div.pr-item',
            h('div.pr-item-main',
              h('b', `${item.featureTitle}: ${fmt(item.n, item.unit)}`),
              h('small', `${item.by} · ${describeSignature(item.signature)} · ${item.why}`))))) : null,

        !actuals.length && !missing.length && !mixed.length && !reprices.length
          ? h('p.sx-quiet', 'No pricing corrections or shipped actuals recorded on this scale yet. Reprice an option in Decide or record an actual after hand-off to build comparable evidence.')
          : null));
  }

  async function runImportPreview() {
    importError = null;
    let parsed;
    try {
      parsed = JSON.parse(importText);
    } catch {
      importError = 'Paste valid JSON with an "items" array.';
      paintImport();
      return;
    }
    const items = Array.isArray(parsed) ? parsed : parsed?.items;
    const source = (!Array.isArray(parsed) && parsed?.source) || importSource.trim() || 'Imported history';
    importBusy = true;
    paintImport();
    try {
      importPreview = await api.pricing.previewImport(ctx.project().id, { source, items });
      importReqId = newRequestId('imp');
    } catch (error) {
      importPreview = null;
      importError = error.message;
    } finally {
      importBusy = false;
      paintImport();
    }
  }

  async function runImportCommit() {
    if (!importPreview || importBusy) return;
    importBusy = true;
    importError = null;
    paintImport();
    try {
      const parsed = JSON.parse(importText);
      const items = Array.isArray(parsed) ? parsed : parsed?.items;
      const source = (!Array.isArray(parsed) && parsed?.source) || importSource.trim() || 'Imported history';
      const result = await api.pricing.commitImport(ctx.project().id, { source, items }, {
        base: importPreview.revision,
        requestId: importReqId ?? newRequestId('imp'),
      });
      importPreview = null;
      importText = '';
      history = result.evidence;
      toast(`Imported ${plural(result.added, 'outcome')}. ${result.linkedLocal ? `${result.linkedLocal} already linked locally.` : ''}`, { quiet: true });
      await actions.openProject(ctx.project().id, { quiet: true });
    } catch (error) {
      importError = error.message;
    } finally {
      importBusy = false;
      paintImport();
    }
  }

  function paintImport() {
    const canImport = canChangeAllowance(ctx.me());
    const featureHref = (id) => `/p/${encodeURIComponent(ctx.project().id)}/f/${encodeURIComponent(id)}/spec`;
    if (!canImport) {
      return repaint(importHost, note('Only the local engineering or lead seat can import external tracker and source-control history.', 'seat'));
    }
    const fileInput = h('input', {
      type: 'file',
      accept: '.json,application/json',
      style: { display: 'none' },
      onchange: async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > MAX_IMPORT_BYTES) {
          importError = `File exceeds the ${Math.round(MAX_IMPORT_BYTES / 1024)} KB limit.`;
          paintImport();
          return;
        }
        importText = await file.text();
        importSource = file.name.replace(/\.json$/i, '');
        importPreview = null;
        importError = null;
        paintImport();
      },
    });
    const sourceInput = h('input.in', {
      value: importSource,
      data: { k: 'pr-import-source' },
      attrs: { 'aria-label': 'Export source label', placeholder: 'Jira + GitHub export' },
      oninput: (e) => { importSource = e.target.value; },
    });
    const textInput = h('textarea.ta.pr-import-ta', {
      value: importText,
      data: { k: 'pr-import-json' },
      attrs: {
        'aria-label': 'External outcomes JSON',
        placeholder: '{"source":"Jira + GitHub","items":[{"externalId":"ENG-12","title":"Camera import","size":4,"unit":"points","completedAt":"2026-11-20","acceptedFirstTime":true,"waitDays":1.5}]}',
      },
      oninput: (e) => { importText = e.target.value; importPreview = null; },
    });

    repaint(importHost, disclosure({
      key: 'pr-import-disclosure',
      cls: 'pr-group',
      open: Boolean(importPreview || importError || importText),
      summary: [h('strong', 'Import tracker and source-control history'), h('small', 'Seed a new workspace from a bounded JSON export')],
      body: () => h('div.pr-import',
        h('p.sx-quiet', 'Preview and deduplicate against linked local releases before saving. Missing rework, wait, or spill fields stay marked as unknown.'),
        h('div.sx-inline',
          sourceInput,
          fileInput,
          h('button.btn.sm', { type: 'button', onclick: () => fileInput.click() }, 'Choose JSON file')),
        textInput,
        importError ? h('p.hs-error', { attrs: { role: 'alert' } }, importError) : null,
        h('div.hs-actions',
          h('button.btn.sm', { type: 'button', disabled: importBusy || !importText.trim(), onclick: runImportPreview }, importBusy ? 'Checking…' : 'Preview import')),
        importPreview ? h('div.pr-import-preview',
          h('p.hs-cap', `Import preview · ${importPreview.source}`),
          h('div.pr-stats',
            h('div.pr-stat', h('small', 'New items'), h('strong', String(importPreview.added))),
            h('div.pr-stat', h('small', 'Linked local skipped'), h('strong', String(importPreview.linkedLocal))),
            h('div.pr-stat', h('small', 'Duplicates skipped'), h('strong', String(importPreview.duplicates))),
            h('div.pr-stat', h('small', 'Unknown wait / rework'), h('strong', `${importPreview.unknownSignals.waitDays} / ${importPreview.unknownSignals.reworked}`))),
          importPreview.evidence ? evidenceView(importPreview.evidence, featureHref) : null,
          h('div.hs-actions',
            h('button.btn.sm.pri', { type: 'button', disabled: importBusy || importPreview.added === 0, onclick: runImportCommit }, importBusy ? 'Importing…' : `Import ${plural(importPreview.added, 'outcome')}`),
            h('button.btn.sm', { type: 'button', disabled: importBusy, onclick: () => { importPreview = null; paintImport(); } }, 'Cancel'))) : null),
    }));
  }

  function sync() {
    const now = draft().now;
    const a = now.allowance ?? {};
    const unit = now.unit ?? 'days';
    const scale = ctx.project().settings.playbook?.scale ?? null;
    const me = ctx.me();
    const dis = !canChangeAllowance(me);
    repaint(banner,
      me?.owner === false
        ? note(me.seat === 'engineering' ? 'Engineering owns this number, and it is saved on the owner’s machine. A shared link cannot change it yet: ask them.' : 'Engineering owns the allowance. You are in the product seat, so you can read it and ask for another.', 'seat')
        : me?.seat === 'product' ? note('Switch to engineering or lead to change the allowance on this machine.', 'seat') : null);
    const pending = ['n', 'basis', 'route'].some((k) => (a[k] ?? null) !== (draft().base.allowance?.[k] ?? null)) || unit !== (draft().base.unit ?? 'days');
    const bandLabel = scale && a.n != null ? R.formatSize(a.n, { unit, scale }) : null;
    repaint(big,
      h('div.al-n',
        stepper('al', `Allowance in ${unit}`, a.n, { min: 1, max: 999, disabled: dis }, (n) => set(['allowance', 'n'], n)),
        h('span', bandLabel ? `${unit} in one hand-off (${bandLabel})` : `${unit} in one hand-off`)),
      h('div.al-who',
        a.n === undefined ? h('b', 'No allowance is set. Every slice fits until one is.')
          : h('b', pending ? `Not saved. It will be recorded as set by ${a.by ?? 'you'}${a.on ? ` on ${a.on}` : ''}.`
            : a.default ? 'The default. Nobody on your team has set it yet.' : `Set by ${a.by ?? 'someone'}${a.on ? ` on ${a.on}` : ''}.`),
        pending ? h('span', `Saved value: ${draft().base.allowance?.n ?? 'none'} ${draft().base.unit ?? 'days'}.`)
          : a.default ? null : h('span', ({ words: 'From the team’s own words.', preset: 'A preset, until a person puts it in their own words.', history: 'From the team’s history.' })[a.route] ?? 'No route is recorded.')));
    const custom = !UNITS.includes(unit);
    repaint(unitBox,
      segmented('al-unit', 'Unit', [...UNITS, ...(custom ? [unit] : [])].map((u) => ({ id: u, name: u, disabled: dis })), unit, (u) => { unitWarn.textContent = ''; set(['unit'], u); }),
      other);
    if (document.activeElement !== other) other.value = '';
    reflect(basis, a.basis ?? '');
    basis.readOnly = dis;
    basisError.textContent = basisProblem(draft().base, now) ?? '';
    const used = a.default ? null : a.route; // the default was arrived at by nobody
    repaint(routes, ROUTES.map((r) => h(`button.al-route${used === r.id ? '.on' : ''}`, {
      type: 'button', disabled: dis, data: { k: `route-${r.id}` }, attrs: { 'aria-expanded': String(asked === r.id) },
      onclick: () => {
        asked = asked === r.id ? null : r.id;
        if (asked === 'history' && (!history || loadedRevision !== ctx.project().revision)) loadEvidence();
        sync();
        helper.querySelector('input, button')?.focus({ preventScroll: true });
      },
    }, h('b', r.name, used === r.id ? h('i.tag', 'in use') : null), h('span', r.what))));
    repaint(helper, dis ? null
      : asked === 'words' ? h('div.al-help',
        question('unit', 'What unit do you estimate in?', { attrs: { placeholder: unit } }),
        question('biggest', 'What is the biggest piece of work you would take in one go without splitting it?', { type: 'number', min: 1, step: 'any', attrs: { placeholder: String(a.n ?? 10) } }),
        question('open', 'How many pieces does one engineer have open at once?', { type: 'number', min: 1, attrs: { placeholder: String(now.playbook?.inflight ?? 2) } }),
        h('div.al-help-a', h('button.btn.sm', { type: 'button', data: { k: 'q-use' }, onclick: useWords }, 'Use these answers'), h('small', 'It changes the draft only. Save when it reads right.')))
        : asked === 'preset' ? h('div.al-presets', PRESETS.map((p) => h('button.al-preset', { type: 'button', data: { k: `preset-${p.id}` }, onclick: () => usePreset(p) }, h('i', `${p.n}`), h('b', p.name), h('span', p.what))))
          : asked === 'history' ? h('div.al-help',
            fetching ? h('p', { role: 'status' }, 'Reading completed slices…')
              : historyError ? h('button.btn.sm', { type: 'button', onclick: loadEvidence }, 'Retry reading team history')
                : history ? [evidenceView(history, (id) => `/p/${encodeURIComponent(ctx.project().id)}/f/${encodeURIComponent(id)}/spec`),
                  h('button.btn.sm', { type: 'button', onclick: useHistory }, 'Use this proposal')]
                  : h('p', 'Team history needs completed slices with a recorded size and first-review decision. Were these recorded in Playout? The team’s words and presets are available now.'))
            : null);

    paintScale();
    if (!pricingLoading && (!pricingData || pricingRevision !== ctx.project().revision)) loadPricingEvidence();
    else paintEvidence();
    paintImport();
    paintTried();
  }

  /** The number tried on the project's own features, before it is saved. */
  function paintTried() {
    const now = draft().now;
    const rows = totalsOn(featureRecords(ctx.project(), () => paintTried()), now);
    if (!rows.length) return repaint(tried);
    const unit = now.unit ?? 'days';
    const scale = now.playbook?.scale ?? ctx.project().settings.playbook?.scale ?? null;
    const max = Math.max(...rows.map((r) => Math.max(r.totals.slice1, r.totals.allowance ?? 0)), 1);
    repaint(tried,
      h('div.sx-sub', 'On your features'),
      h('ul.al-tried', rows.map((r) => {
        const s = scaleSummaryFor(r.record, { ...now, playbook: { ...now.playbook, ...(scale ? { scale } : {}) } });
        const t = r.totals;
        const label = scale ? s.summaryLabel
          : t.allowance === null ? `${t.slice1} ${unit}`
          : t.over ? `${t.slice1} of ${t.allowance}, ${t.over} over` : `${t.slice1} of ${t.allowance} ${unit}`;
        return h(`li${t.over ? '.over' : ''}`,
          h('a', { href: `/p/${encodeURIComponent(ctx.project().id)}/f/${encodeURIComponent(r.id)}`, data: { k: `tried-${r.id}` } }, r.title),
          h('span.al-bar', h('i', { style: { width: `${Math.min(100, (t.slice1 / max) * 100)}%` } }), t.allowance !== null ? h('em', { style: { left: `${Math.min(100, (t.allowance / max) * 100)}%` } }) : null),
          h('span.al-amt', { tabindex: scale ? '0' : undefined, title: scale ? s.focusDetail : undefined }, label),
          t.over ? icon('gauge') : null);
      })),
      read(now, ['unit']) !== read(draft().base, ['unit']) ? note('Changing the unit does not reprice anything: prices already made keep their numbers.', 'gauge') : null);
  }

  return { id: 'allowance', el, body, sync };
}
