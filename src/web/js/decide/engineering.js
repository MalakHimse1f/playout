// Engineering decisions UI in Decide (DESIGN.md section C, AGENT-HELP.md Pattern A + plain form).
// No disclosure triangles (uses disclosure()), no plain selects (uses picker()/formPicker()), no left borders.

import { holds } from '../../../core/seats.js';
import * as E from '/core/engineering-refs.js';
import * as R from '/core/record.js';
import { api, newRequestId, registerApi } from '../api.js';
import { disclosure, formPicker } from '../controls.js';
import { registerReadyJump } from '../frame.js';
import { registerDeriveSelector } from '../state.js';
import { dialog, h, icon, modKey, relTime, toast } from '../ui.js';
import { long, num } from './words.js';

let registered = false;
let pendingJump = null; // { kind: 'fact' | 'engineering', factId?, decisionId?, optionId?, refId? }
const jumpListeners = new Set();

export function takePendingDecideJump() {
  const hit = pendingJump;
  pendingJump = null;
  return hit;
}

export function onDecideJump(fn) {
  jumpListeners.add(fn);
  return () => jumpListeners.delete(fn);
}

function dispatchDecideJump(target) {
  pendingJump = target;
  for (const fn of [...jumpListeners]) {
    try { fn(target); } catch (error) { console.error(error); }
  }
}

/** Ensures engineering.css is linked in browser environments even before index.html integration lands. */
export function ensureEngineeringStyles() {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.querySelector('link[href="/web/css/engineering.css"]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/web/css/engineering.css';
  document.head.append(link);
}

/** Registers core checks/renderers, web API namespace, derive selector, and ready-check jumps. Idempotent. */
export function registerEngineeringWeb() {
  ensureEngineeringStyles();
  if (registered) return;
  registered = true;

  E.registerEngineeringRefsCore();

  if (!api.engineering) {
    registerApi('engineering', ({ get, enc, P }) => ({
      templates: (p) => get(`${P(p)}/engineering/templates`),
      template: (p, id) => get(`${P(p)}/engineering/templates/${enc(id)}`),
    }));
  }

  registerDeriveSelector('engineering', (record, settings) => ({
    refs: E.activeEngineeringRefs(record),
    openHolds: R.openEngineeringHolds(record, settings),
    exclusions: E.engineeringExclusions(record),
    riskHolds: E.engineeringRiskHolds(record, settings),
    factProposals: E.engineeringFactProposals(record),
  }));

  registerReadyJump('engineering-refs', (ctx = {}) => {
    const rec = ctx.state?.get?.()?.view?.record ?? ctx.record;
    const settings = ctx.state?.get?.()?.project?.settings ?? ctx.settings ?? {};
    const hold = R.openEngineeringHolds(rec, settings)[0]
      ?? E.engineeringExclusions(rec)[0]?.ref
      ?? E.engineeringRiskHolds(rec, settings)[0]?.ref
      ?? null;
    const firstOpt = hold?.options?.[0]?.split('/') ?? [];
    const decisionId = ctx.decisionId ?? firstOpt[0] ?? hold?.decisions?.[0] ?? null;
    const optionId = ctx.optionId ?? firstOpt[1] ?? null;
    dispatchDecideJump({ kind: 'engineering', decisionId, optionId, refId: hold?.id ?? null });
    ctx.go?.('decide');
  });

  registerReadyJump('facts', (ctx = {}) => {
    const rec = ctx.state?.get?.()?.view?.record ?? ctx.record;
    const factId = ctx.factId ?? R.factsConfirmedForRelease(rec).unconfirmed[0]?.fact?.id ?? null;
    dispatchDecideJump({ kind: 'fact', factId });
    ctx.go?.('decide');
  });
}

// ---------- local download and copy helpers (zero external traffic) ----------

function downloadMarkdown(filename, content) {
  const safe = `${String(filename || 'engineering-question').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'engineering-question'}.md`;
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safe;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyLocalText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${label} copied.`);
  } catch {
    const area = h('textarea.ta.mono', { value: text, readOnly: true, attrs: { rows: 12, 'aria-label': label } });
    setTimeout(() => { area.focus(); area.select(); area.scrollTop = 0; }, 50);
    dialog({
      title: `Copy ${label.toLowerCase()}`,
      sub: `Press ${modKey()} C to copy the selected text. Nothing is sent to any tracker.`,
      body: area,
      wide: true,
      actions: [{ label: 'Done' }],
    });
  }
}

// ---------- dialogs ----------

/** Pattern A crafted dialog: prepare local hand-over (ADR Markdown download or copyable issue draft). */
export async function prepareHandoverDialog(env, ref) {
  const record = env.record();
  const settings = env.settings();
  const state = env.state.get();
  const projectId = env.frame.projectId;
  const isOwner = state.me?.owner !== false;

  let templates = [{ id: 'default', name: 'Default ADR template', source: 'built-in' }];
  if (isOwner && projectId && api.engineering?.templates) {
    try {
      const res = await api.engineering.templates(projectId);
      if (Array.isArray(res?.templates) && res.templates.length) templates = res.templates;
    } catch {
      // Fall back to the local built-in template without interrupting hand-over.
    }
  }

  let selectedTemplateId = templates[0].id;
  let templateText = null;
  let questionText = ref.question;

  const currentRef = () => ({ ...ref, question: questionText.trim() || ref.question });
  const adrText = () => E.renderEngineeringAdrDraft(record, currentRef(), { templateText, project: settings });
  const issueDraft = () => E.renderEngineeringIssueDraft(record, currentRef(), { project: settings });

  const questionInput = h('textarea.ta', {
    value: ref.question,
    attrs: { rows: 3, 'aria-label': 'Question for engineering', maxLength: 500 },
  });
  const preview = h('pre.eng-pre', adrText());
  const refreshPreview = () => { preview.textContent = adrText(); };
  questionInput.addEventListener('input', () => {
    questionText = questionInput.value;
    refreshPreview();
  });

  let templateRow = null;
  if (isOwner && templates.length > 1) {
    const pick = formPicker(
      'eng-template',
      'ADR template',
      templates.map((t) => ({ id: t.id, name: t.name, hint: t.source === 'project' ? 'Project file' : 'Built-in' })),
      selectedTemplateId,
      async (id) => {
        selectedTemplateId = id;
        if (id === 'default') {
          templateText = null;
          refreshPreview();
          return;
        }
        try {
          const loaded = await api.engineering.template(projectId, id);
          templateText = loaded?.text ?? null;
        } catch (error) {
          toast(error.message || 'Could not load that template.', { quiet: true });
          templateText = null;
        }
        refreshPreview();
      },
    );
    templateRow = h('div.field', h('label', 'ADR template'), pick);
  }

  const decisions = R.allDecisions(record).filter((d) => (ref.decisions ?? []).includes(d.id) || (ref.scenarios ?? []).includes(d.id));
  const unit = settings.unit ?? 'days';
  const summaryLines = [
    decisions.length ? `Scenario: ${decisions.map((d) => d.title).join(', ')}.` : null,
    ref.priceRange ? `Pending range: ${num(ref.priceRange.lo)} to ${long(ref.priceRange.hi, unit)}.` : null,
    'What product needs back: accepted record link, owner, and product consequences (price, allowed or excluded options, fact, risk, or no product change).',
  ].filter(Boolean);

  await dialog({
    title: 'Prepare hand-over',
    sub: 'Exported drafts stay local on your machine. Nothing is posted to a repository or tracker.',
    wide: true,
    body: h('div.eng-dlg',
      h('div.eng-summary', summaryLines.map((line) => h('span', line))),
      h('div.field', h('label', 'Question for engineering'), questionInput),
      templateRow,
      h('div.field',
        h('label', 'Local ADR draft (engineering conclusion left blank)'),
        preview,
        h('small', `Issue draft mapping: ${issueDraft().tracker} (${Object.keys(issueDraft().fields).join(', ')}).`))),
    actions: [
      { label: 'Close' },
      {
        label: 'Copy issue draft',
        keep: true,
        on: async () => { await copyLocalText(issueDraft().text, 'Issue draft'); },
      },
      {
        label: 'Download record template',
        primary: true,
        keep: true,
        on: () => {
          downloadMarkdown(ref.title || ref.id, adrText());
          toast('Local ADR draft downloaded.');
        },
      },
    ],
  });
}

/** Flag a new engineering question on a decision/option. Product or engineering seat. */
export async function flagEngineeringDialog(env, decision, option = null) {
  const settings = env.settings();
  const unit = settings.unit ?? 'days';
  const cost = option ? (env.view().options.get(decision.id)?.find((x) => x.option.id === option.id)?.cost ?? option.cost) : null;

  const titleIn = h('input.in', { value: option ? `${decision.title}: ${option.name}` : decision.title, attrs: { maxLength: 100, 'aria-label': 'Short title' } });
  const questionIn = h('textarea.ta', { attrs: { rows: 3, maxLength: 500, placeholder: 'What does engineering need to decide before product can count on this?', 'aria-label': 'Product question' } });
  const ownerIn = h('input.in', { attrs: { maxLength: 80, placeholder: 'Optional, e.g. Morgan', 'aria-label': 'Engineering owner' } });
  const loIn = h('input.in', { type: 'number', min: '0', step: '0.25', value: cost ? String(cost.lo) : '', attrs: { 'aria-label': `Low estimate in ${unit}` } });
  const hiIn = h('input.in', { type: 'number', min: '0', step: '0.25', value: cost ? String(cost.hi) : '', attrs: { 'aria-label': `High estimate in ${unit}` } });

  const payload = await dialog({
    title: 'Flag an engineering decision',
    sub: option ? `${decision.title}: ${option.name}.` : decision.title,
    body: h('div.eng-dlg',
      h('div.field', h('label', 'Short topic'), titleIn),
      h('div.field', h('label', 'Question for engineering'), questionIn),
      h('div.field', h('label', 'Engineering owner (optional)'), ownerIn),
      h('div.eng-row2',
        h('div.field', h('label', `Low estimate (${unit})`), loIn),
        h('div.field', h('label', `High estimate (${unit})`), hiIn))),
    actions: [
      { label: 'Cancel' },
      {
        label: 'Flag engineering decision',
        primary: true,
        on: () => {
          const question = questionIn.value.trim();
          if (!question) throw new Error('Write the question for engineering.');
          const out = {
            title: titleIn.value.trim() || undefined,
            question,
            decisions: [decision.id],
            scenarios: [decision.id],
            ...(option ? { options: [`${decision.id}/${option.id}`] } : {}),
            ...(ownerIn.value.trim() ? { owner: ownerIn.value.trim() } : {}),
          };
          if (loIn.value !== '' || hiIn.value !== '') {
            const lo = Number(loIn.value || 0);
            const hi = Number(hiIn.value || lo);
            if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo < 0 || hi < lo) {
              throw new Error('Range must be two numbers with low less than or equal to high.');
            }
            out.priceRange = { lo, hi };
          }
          return out;
        },
      },
    ],
  });

  if (!payload) return null;
  const reply = await env.actions.applyOpChecked('flagEngineeringQuestion', [payload], { requestId: newRequestId('eng-flag') });
  if (reply) toast('Engineering decision flagged.');
  return reply;
}

/** Assign owner, link, or range to an open engineering ref. Engineering seat only. */
export async function assignEngineeringDialog(env, ref) {
  const unit = env.settings().unit ?? 'days';
  const ownerIn = h('input.in', { value: ref.owner ?? '', attrs: { maxLength: 80, placeholder: 'Morgan', 'aria-label': 'Engineering owner' } });
  const linkIn = h('input.in', { value: ref.link ?? '', attrs: { maxLength: 500, placeholder: 'docs/adr/0012-background-refresh.md or https://...', 'aria-label': 'Record link' } });
  const loIn = h('input.in', { type: 'number', min: '0', step: '0.25', value: ref.priceRange ? String(ref.priceRange.lo) : '', attrs: { 'aria-label': `Low estimate in ${unit}` } });
  const hiIn = h('input.in', { type: 'number', min: '0', step: '0.25', value: ref.priceRange ? String(ref.priceRange.hi) : '', attrs: { 'aria-label': `High estimate in ${unit}` } });

  const payload = await dialog({
    title: 'Assign engineering decision',
    sub: ref.question,
    body: h('div.eng-dlg',
      h('div.field', h('label', 'Engineering owner'), ownerIn),
      h('div.field', h('label', 'Record link (HTTPS URL or project-relative path)'), linkIn),
      h('div.eng-row2',
        h('div.field', h('label', `Low range (${unit})`), loIn),
        h('div.field', h('label', `High range (${unit})`), hiIn))),
    actions: [
      { label: 'Cancel' },
      {
        label: 'Save assignment',
        primary: true,
        on: () => {
          const out = {};
          if (ownerIn.value.trim()) out.owner = ownerIn.value.trim();
          if (linkIn.value.trim()) {
            if (!E.isValidEngineeringLink(linkIn.value.trim())) {
              throw new Error('Use a durable HTTPS URL or a project-relative path such as docs/adr/0012.md.');
            }
            out.link = linkIn.value.trim();
          }
          if (loIn.value !== '' || hiIn.value !== '') {
            const lo = Number(loIn.value || 0);
            const hi = Number(hiIn.value || lo);
            if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo < 0 || hi < lo) {
              throw new Error('Range must be two numbers with low less than or equal to high.');
            }
            out.priceRange = { lo, hi };
          }
          if (!Object.keys(out).length) throw new Error('Enter an owner, record link, or price range.');
          return out;
        },
      },
    ],
  });

  if (!payload) return null;
  const reply = await env.actions.applyOpChecked('assignEngineeringRef', [ref.id, payload], { requestId: newRequestId('eng-assign') });
  if (reply) toast('Engineering assignment saved.');
  return reply;
}

const EFFECT_KIND_OPTIONS = [
  { id: 'none', name: 'No product change', hint: 'Decided with no change to price, options, or facts' },
  { id: 'price', name: 'Correct price', hint: 'Set firm price or narrower range for an option' },
  { id: 'exclude', name: 'Exclude option', hint: 'Rule out an option and reopen if chosen' },
  { id: 'allow', name: 'Allow option', hint: 'Confirm an option is feasible' },
  { id: 'fact', name: 'Propose fact', hint: 'Surface a fact for product to decide' },
  { id: 'risk', name: 'Add risk flag', hint: 'Require a separate engineering sign-off' },
];

const RISK_FLAG_OPTIONS = [
  { id: 'new-infrastructure', name: 'New infrastructure' },
  { id: 'data-model', name: 'Data model' },
  { id: 'privacy', name: 'Privacy' },
  { id: 'billing', name: 'Billing' },
  { id: 'navigation', name: 'Navigation' },
  { id: 'release', name: 'Release' },
];

/** Plain form dialog for engineering to record the accepted record link, owner, and typed product consequences. */
export async function resolveEngineeringDialog(env, ref) {
  const record = env.record();
  const unit = env.settings().unit ?? 'days';
  const me = env.state.get().me;

  const decisions = R.allDecisions(record).filter((d) => (ref.decisions ?? []).includes(d.id) || (ref.scenarios ?? []).includes(d.id));
  const scopeDecisions = decisions.length ? decisions : R.allDecisions(record);
  const optionEntries = scopeDecisions.flatMap((d) => d.options.map((o) => ({
    id: `${d.id}/${o.id}`,
    name: `${d.title}: ${o.name}`,
    decision: d.id,
    option: o.id,
  })));

  const ownerIn = h('input.in', { value: ref.owner || me?.name || '', attrs: { maxLength: 80, placeholder: 'Morgan', 'aria-label': 'Engineering owner' } });
  const linkIn = h('input.in', { value: ref.link ?? '', attrs: { maxLength: 500, placeholder: 'docs/adr/0012-background-refresh.md', 'aria-label': 'Accepted record link' } });

  let effectKind = 'price';
  let pickedOpt = ref.options?.[0] ?? optionEntries[0]?.id ?? '';
  let pickedFlag = 'new-infrastructure';
  const addedEffects = [];

  const priceIn = h('input.in', { type: 'number', min: '0', step: '0.25', value: ref.priceRange ? String(ref.priceRange.lo) : '', attrs: { 'aria-label': `Price in ${unit}` } });
  const whyIn = h('input.in', { attrs: { maxLength: 240, placeholder: 'Short reason or constraint for product', 'aria-label': 'Reason or note' } });
  const factQIn = h('input.in', { attrs: { maxLength: 240, placeholder: 'New fact question for product', 'aria-label': 'Fact question' } });
  const factAIn = h('input.in', { attrs: { maxLength: 240, placeholder: 'Optional proposed answer', 'aria-label': 'Proposed answer' } });

  const fieldsHost = h('div.eng-dlg');
  const addedHost = h('div.eng-fx-added');

  const buildCurrentEffect = () => {
    if (effectKind === 'none') return { kind: 'none', ...(whyIn.value.trim() ? { note: whyIn.value.trim() } : {}) };
    if (effectKind === 'fact') {
      const question = factQIn.value.trim();
      if (!question) throw new Error('Write the fact question for product.');
      return { kind: 'fact', question, ...(factAIn.value.trim() ? { answer: factAIn.value.trim() } : {}), ...(whyIn.value.trim() ? { note: whyIn.value.trim() } : {}) };
    }
    if (!pickedOpt || !pickedOpt.includes('/')) throw new Error('Choose the affected option.');
    const [decision, option] = pickedOpt.split('/');
    if (effectKind === 'price') {
      const n = Number(priceIn.value);
      if (priceIn.value === '' || !Number.isFinite(n) || n < 0) throw new Error(`Enter a valid price in ${unit}.`);
      return { kind: 'price', decision, option, n, ...(whyIn.value.trim() ? { why: whyIn.value.trim() } : {}) };
    }
    if (effectKind === 'exclude') {
      const why = whyIn.value.trim();
      if (!why) throw new Error('Say why engineering rules out this option.');
      return { kind: 'exclude', decision, option, why };
    }
    if (effectKind === 'allow') {
      return { kind: 'allow', decision, option, ...(whyIn.value.trim() ? { note: whyIn.value.trim() } : {}) };
    }
    if (effectKind === 'risk') {
      return { kind: 'risk', decision, option, flag: pickedFlag, ...(whyIn.value.trim() ? { note: whyIn.value.trim() } : {}) };
    }
    throw new Error('Choose a consequence kind.');
  };

  const paintAdded = () => {
    addedHost.replaceChildren(...addedEffects.map((ef, idx) => h('div.eng-fx-item',
      h('span', E.formatEngineeringEffect(ef, record, unit)),
      h('button.lk', { type: 'button', onclick: () => { addedEffects.splice(idx, 1); paintAdded(); } }, 'Remove'))));
  };

  const paintFields = () => {
    const optPicker = optionEntries.length
      ? formPicker('eng-opt', 'Option', optionEntries, pickedOpt, (id) => { pickedOpt = id; })
      : null;
    const flagPicker = formPicker('eng-flag', 'Risk sign-off flag', RISK_FLAG_OPTIONS, pickedFlag, (id) => { pickedFlag = id; });

    const children = [];
    if (['price', 'exclude', 'allow', 'risk'].includes(effectKind) && optPicker) {
      children.push(h('div.field', h('label', 'Affected option'), optPicker));
    }
    if (effectKind === 'price') {
      children.push(h('div.field', h('label', `Firm price (${unit})`), priceIn));
    }
    if (effectKind === 'risk') {
      children.push(h('div.field', h('label', 'Sign-off area'), flagPicker));
    }
    if (effectKind === 'fact') {
      children.push(
        h('div.field', h('label', 'Fact question'), factQIn),
        h('div.field', h('label', 'Suggested answer (optional)'), factAIn),
      );
    }
    children.push(h('div.field', h('label', effectKind === 'exclude' ? 'Why it is excluded' : 'Note for product'), whyIn));
    fieldsHost.replaceChildren(...children);
  };

  const kindPicker = formPicker('eng-kind', 'Product consequence', EFFECT_KIND_OPTIONS, effectKind, (id) => {
    effectKind = id;
    paintFields();
  });
  paintFields();

  const addBtn = h('button.btn.sm', {
    type: 'button',
    onclick: () => {
      try {
        addedEffects.push(buildCurrentEffect());
        whyIn.value = '';
        factQIn.value = '';
        factAIn.value = '';
        paintAdded();
      } catch (error) {
        toast(error.message, { quiet: true });
      }
    },
  }, 'Add another consequence');

  const payload = await dialog({
    title: 'Record engineering consequence',
    sub: 'Only the link, owner, and product consequences enter the feature record.',
    wide: true,
    body: h('div.eng-dlg',
      h('div.eng-row2',
        h('div.field', h('label', 'Engineering owner'), ownerIn),
        h('div.field', h('label', 'Accepted record link'), linkIn)),
      h('div.eng-fx-box',
        h('div.field', h('label', 'Consequence for product'), kindPicker),
        fieldsHost,
        h('div.eng-acts', addBtn),
        addedHost)),
    actions: [
      { label: 'Cancel' },
      {
        label: 'Mark decided',
        primary: true,
        on: () => {
          const owner = ownerIn.value.trim();
          const link = linkIn.value.trim();
          if (!owner) throw new Error('Name the engineering owner.');
          if (!E.isValidEngineeringLink(link)) {
            throw new Error('Attach a durable HTTPS URL or a project-relative path such as docs/adr/0012.md.');
          }
          const effects = [...addedEffects];
          if (!effects.length) effects.push(buildCurrentEffect());
          return { owner, link, effects };
        },
      },
    ],
  });

  if (!payload) return null;
  const reply = await env.actions.applyOpChecked('resolveEngineeringRef', [ref.id, payload], { requestId: newRequestId('eng-resolve') });
  if (reply) toast('Recorded. Product sees the updated constraints and any engineering hold is refreshed.');
  return reply;
}

// ---------- inspector rendering ----------

function renderLinkNode(link) {
  if (!link) return null;
  if (/^https:\/\//i.test(link)) {
    return h('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, link);
  }
  return h('code', link);
}

function renderRefCard(env, ref, { isHeld = false } = {}) {
  const record = env.record();
  const unit = env.settings().unit ?? 'days';
  const seat = env.seat();
  const isEng = holds(seat, ['engineering', 'lead']);
  const isOpen = ref.status === 'open';
  const isSuperseded = ref.status === 'superseded';

  const statusTag = isOpen ? h('span.tag.ink', 'Open') : isSuperseded ? h('span.tag', 'Superseded') : h('span.tag', 'Decided');
  const rangeText = isOpen && ref.priceRange ? `Range: ${num(ref.priceRange.lo)} to ${long(ref.priceRange.hi, unit)}` : null;

  const history = (ref.history ?? []).length
    ? disclosure({
      key: `eng-hist-${ref.id}`,
      cls: 'eng-hist',
      summary: `History (${ref.history.length})`,
      body: () => h('ul.eng-hist-list', ref.history.map((entry) => h('li',
        h('b', entry.action), ' by ', entry.by, ', ', relTime(entry.at),
        entry.owner ? ` · owner ${entry.owner}` : '',
        entry.link ? ` · ${entry.link}` : '',
        entry.reopened?.length ? ` · reopened ${entry.reopened.join(', ')}` : ''))),
    })
    : null;

  const effectsList = ref.status === 'decided' && (ref.effects ?? []).length
    ? h('ul.eng-effects', ref.effects.map((ef) => h('li', E.formatEngineeringEffect(ef, record, unit))))
    : null;

  const acts = [];
  if (isOpen) {
    acts.push(h('button.btn.sm.pri', { type: 'button', data: { k: `eng-handover-${ref.id}` }, onclick: () => prepareHandoverDialog(env, ref) }, 'Prepare hand-over'));
    if (isEng) {
      acts.push(h('button.btn.sm', { type: 'button', data: { k: `eng-resolve-${ref.id}` }, onclick: () => resolveEngineeringDialog(env, ref) }, 'Record consequence'));
      acts.push(h('button.lk', { type: 'button', data: { k: `eng-assign-${ref.id}` }, onclick: () => assignEngineeringDialog(env, ref) }, 'Assign'));
    }
  } else if (ref.status === 'decided') {
    acts.push(h('button.btn.sm', { type: 'button', data: { k: `eng-handover-${ref.id}` }, onclick: () => prepareHandoverDialog(env, ref) }, 'Prepare hand-over'));
  }

  return h(`div.eng-card${isOpen ? '.is-open' : isSuperseded ? '.is-superseded' : '.is-decided'}`, { data: { engRef: ref.id } },
    h('div.eng-head', h('b', ref.title || ref.question), statusTag),
    ref.title ? h('p.eng-q', ref.question) : null,
    isHeld ? h('div.eng-hold', icon('rules'), h('span', h('b', E.formatEngineeringHoldLabel(ref)), ref.link ? [' · ', renderLinkNode(ref.link)] : null)) : null,
    h('div.eng-meta',
      h('span', `Owner: ${ref.owner || 'Unassigned'}`),
      rangeText ? h('span', rangeText) : null,
      ref.link ? renderLinkNode(ref.link) : null,
      isSuperseded && ref.supersededBy ? h('span', `Superseded by ${ref.supersededBy}`) : null),
    effectsList,
    acts.length ? h('div.eng-acts', acts) : null,
    history);
}

/** Option inspector section for Decide: shows "Needs an engineering decision", range, hand-over, and consequences. */
export function optionEngineeringSection(env, decision, option, delay = 6) {
  const record = env.record();
  const settings = env.settings();
  const seat = env.seat();
  const canFlag = !record.handoff && holds(seat, ['product', 'engineering', 'lead']);
  const refs = E.engineeringRefsForOption(record, decision.id, option.id, { includeSuperseded: true });
  const openHolds = new Set(R.openEngineeringHolds(record, settings).map((r) => r.id));
  const exclusion = E.optionExcludedByEngineering(record, decision.id, option.id);
  const needs = Boolean(option.needs_eng) || refs.some((r) => r.status === 'open');

  const active = refs.filter((r) => r.status !== 'superseded');
  const superseded = refs.filter((r) => r.status === 'superseded');
  const heading = needs ? 'Needs an engineering decision' : 'Engineering decisions';

  return h('div.sec', { style: { '--d': delay }, data: { sec: 'engineering-refs' } },
    h('h4', heading),
    exclusion ? h('div.eng-hold', icon('rules'), h('span', h('b', 'Excluded by engineering. '), exclusion.why, exclusion.ref.link ? [' (', renderLinkNode(exclusion.ref.link), ')'] : null)) : null,
    active.length
      ? h('div.eng-list', active.map((ref) => renderRefCard(env, ref, { isHeld: openHolds.has(ref.id) })))
      : h('p', option.needs_eng
        ? 'This option depends on an engineering decision. Flag the question to prepare a local hand-over and track its consequences.'
        : 'No engineering decision is linked to this option.'),
    superseded.length
      ? disclosure({
        key: `eng-sup-${decision.id}-${option.id}`,
        cls: 'eng-hist',
        summary: `Superseded records (${superseded.length})`,
        body: () => h('div.eng-list', superseded.map((ref) => renderRefCard(env, ref))),
      })
      : null,
    canFlag
      ? h('div.eng-acts', { style: { marginTop: '8px' } },
        h('button.btn.sm', { type: 'button', data: { k: 'flag-engineering' }, onclick: () => flagEngineeringDialog(env, decision, option) }, 'Flag engineering question'))
      : null);
}

/** Decision inspector section shown when any engineering ref applies to the decision. */
export function decisionEngineeringSection(env, decision, delay = 2) {
  const record = env.record();
  const settings = env.settings();
  const refs = E.engineeringRefsForDecision(record, decision.id);
  if (!refs.length) return null;
  const openHolds = new Set(R.openEngineeringHolds(record, settings).map((r) => r.id));
  return h('div.sec', { style: { '--d': delay }, data: { sec: 'decision-engineering-refs' } },
    h('h4', 'Engineering decisions'),
    h('div.eng-list', refs.map((ref) => renderRefCard(env, ref, { isHeld: openHolds.has(ref.id) }))));
}
