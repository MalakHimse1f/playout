// The playbook (spec 8.5, design Section D): how this team gets to a decision, how it is written down,
// how changes are tried on past slices, owned by part, backed by distinct people, and shared as portable bundles.

import { holds } from '../../../core/seats.js';
import * as R from '/core/record.js';
import {
  BACKING_WHEN,
  CHECKLIST_ITEMS,
  FEATURE_SIZES,
  OUTPUT_FORMATS,
  OUTPUT_HARNESSES,
  OUTPUT_SOURCE_FIELDS,
  OUTPUT_TRACKERS,
  PLAYBOOK_PARTS,
  PLAYBOOK_PRESETS,
  SLOT_LEVELS,
  SLOT_READERS,
  changedPlaybookParts,
  commentBackingSummary,
  isScreenless,
  mapWorkOrders,
  playbookReadyChecks,
  slotAnswerKey,
  renderMappedOutputsMarkdown,
} from '/core/playbook-policy.js';
import { api, newRequestId, registerApi } from '../api.js';
import { disclosure, picker } from '../controls.js';
import { registerReadyJump } from '../frame.js';
import { actions, getState, registerDeriveSelector } from '../state.js';
import { dialog, h, icon, relTime, toast } from '../ui.js';
import { STEP_NAME, departureState, roleName } from './departures.js';
import { flagName, isOwnTemplate, joinWords, templateName } from '../steps/common.js';
import { FACT_KINDS, GUARANTEES, REQUIRED_STATES, SIGNOFF, STEPS, playbookProblems } from './model.js';
import { chips, copyText, note, reflect, repaint, row, sectionBox, stepper, toggle } from './parts.js';
import { featureRecords, simulateLocalTrial } from './records.js';
import { isMissing, missingTemplate, templateCards } from './templates.js';
import { held, markBlocking, showBlocking } from './blocking.js';

const lower = (list) => joinWords(list.map((x) => x.toLowerCase()));

// ---------- Wave 1 seam registration (exported for Wave 4 boot wiring; safe to call multiple times) ----------

export function ensurePlaybookCss() {
  if (typeof document === 'undefined') return;
  if (document.querySelector('link[href="/web/css/playbook.css"]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/web/css/playbook.css';
  document.head.append(link);
}

export function registerPlaybookApi() {
  if (api.playbook) return api.playbook;
  return registerApi('playbook', ({ get, post, P, enc }) => ({
    preview: (p, body) => post(`${P(p)}/playbook/preview`, body),
    exportUrl: (p) => `${P(p)}/playbook/export?download=1`,
    exportBundle: (p) => get(`${P(p)}/playbook/export`),
    importBundle: (p, body) => post(`${P(p)}/playbook/import`, body),
    proposals: (p) => get(`${P(p)}/playbook/proposals`),
    createProposal: (p, body) => post(`${P(p)}/playbook/proposals`, body),
    approveProposal: (p, id, body) => post(`${P(p)}/playbook/proposals/${enc(id)}/approve`, body),
    applyProposal: (p, id, body) => post(`${P(p)}/playbook/proposals/${enc(id)}/apply`, body),
    roles: (p) => get(`${P(p)}/playbook/roles`),
    assignRole: (p, body) => post(`${P(p)}/playbook/roles`, body),
    createInvite: (p, body) => post(`${P(p)}/playbook/invites`, body),
    claimInvite: (p, body) => post(`${P(p)}/playbook/invites/claim`, body),
  }));
}

export function registerPlaybookWeb() {
  ensurePlaybookCss();
  registerPlaybookApi();
  registerDeriveSelector('playbook', (record, settings) => {
    const playbook = R.effectivePlaybook(record, settings);
    const screenless = isScreenless(record);
    const extraChecks = playbookReadyChecks(record, settings);
    const departures = R.approvedDepartures(record);
    const pendingDepartures = R.sliceDepartures(record).filter((d) => d.status === 'pending');
    const mapped = mapWorkOrders(record, settings);
    const backingByComment = Object.fromEntries(
      (record?.comments ?? [])
        .filter((c) => c.state === 'open')
        .map((c) => [c.id, commentBackingSummary(record, c, settings)]),
    );
    return {
      screenless,
      layoutPendingDecisions: screenless === 'unknown' && (playbook.skipWhen ?? []).some((r) => r.step === 'layout' && r.when === 'screenless'),
      extraChecks,
      departures,
      pendingDepartures,
      mapped,
      backingByComment,
    };
  });
  const jumpToSlot = (ctx) => {
    ctx?.go?.('spec');
    if (ctx?.drawer && ctx?.record) {
      ctx.drawer.open({
        title: 'Required details',
        sub: 'Link each detail to a decision or team rule, or say why it does not apply.',
        body: slotAnswerPanel(ctx, ctx.record, ctx.line?.items?.[0]),
      });
    }
  };
  registerReadyJump('playbook-slots', jumpToSlot);
  registerReadyJump('playbook-slot', jumpToSlot);
}

// ---------- reusable trial comparison card (shared with setup.js) ----------

export function renderTrialPanel(projectId, trial, { onPickSnapshot, onClose, keyPrefix = 'pb-tr' } = {}) {
  if (!trial) return null;
  const pool = trial.hasPastSlices ? (trial.releasedResults ?? []) : (trial.draftResults ?? []);
  const selected = trial.selected ?? pool[0] ?? null;
  const encP = encodeURIComponent(projectId);
  const stepNames = (steps) => joinWords(steps.map((id) => STEPS.find((step) => step.id === id)?.name ?? id));

  const pickEl = pool.length > 1 && onPickSnapshot
    ? picker(
        `${keyPrefix}-snap`,
        trial.hasPastSlices ? 'Past slice' : 'Draft slice',
        pool.map((r) => ({ id: r.featureId, name: r.title, hint: r.wouldFail ? 'would fail' : 'passes' })),
        selected?.featureId ?? '',
        (id) => onPickSnapshot(id),
      )
    : null;

  const missingKits = trial.missingBindings?.kits ?? [];
  const missingRoles = trial.missingBindings?.roles ?? [];

  const summaryText = trial.hasPastSlices
    ? `${trial.wouldFailCount} of ${trial.comparedCount} comparable past ${trial.comparedCount === 1 ? 'slice' : 'slices'} would fail under these rules. Existing releases keep their original playbook.`
    : pool.length
      ? 'No past slice yet. Showing a separate preview on current drafts. Approval records no historical trial.'
      : 'No past slice yet. Approval records no historical trial.';

  const diffRows = (selected?.readyChanges ?? []).map((c) => {
    const step = c.id === 'layout' ? 'layout' : c.id === 'facts' ? 'decide' : 'spec';
    const href = `/p/${encP}/f/${encodeURIComponent(selected.featureId)}/${step}`;
    return h('li',
      h('span', h('b', c.label), `: ${c.afterPass ? c.afterDetail : c.afterDetail || 'Fails'}`),
      h('span.pb-tags',
        h('i.tag', c.afterPass ? 'passes' : 'fails'),
        !c.afterPass ? h('a.lk', { href }, 'Open slice') : null));
  });

  const shortDetail = (text) => {
    const parts = String(text ?? '').split(';').map((s) => s.trim()).filter(Boolean);
    if (parts.length <= 1) return parts[0] ?? 'See checks below.';
    return `${parts[0]}, and ${parts.length - 1} more`;
  };

  const failureLinks = (selected?.failures ?? []).map((f) => {
    const step = f.jumpTo?.step ?? 'spec';
    const href = `/p/${encP}/f/${encodeURIComponent(f.jumpTo?.featureId ?? selected.featureId)}/${step}`;
    const showDetail = f.detail && !f.label.toLowerCase().includes(f.detail.toLowerCase().replace(/\bis\b/g, '').replace(/\s+/g, ' ').trim());
    return h('li',
      h('span', h('b', f.label), showDetail ? ` · ${f.detail}` : null),
      h('a.lk', { href }, 'Inspect'));
  });

  const specDiffBody = () => {
    if (!selected) return h('p.sx-quiet', 'No slice selected.');
    if (!selected.specChanged) return h('p.sx-quiet', 'Rendered spec text is unchanged.');
    const lines = (selected.specDiff ?? []).slice(0, 120);
    return h('div.df', { attrs: { role: 'region', 'aria-label': 'Before and after spec diff' } },
      lines.map((l) => h(`div.df-l${l.t === '+' ? '.add' : l.t === '-' ? '.del' : '.same'}`,
        h('i', l.t === ' ' ? '' : l.t), h('span', l.text || ' '))));
  };

  const mappedBody = () => {
    const mapped = selected?.proposed?.mappedOrders;
    if (!mapped) return h('p.sx-quiet', 'No output mapping configured on this proposal.');
    return h('div',
      h('p.sx-quiet', `${mapped.tracker} · ${mapped.format} · harness: ${mapped.harness}`),
      h('pre.pb-pre', JSON.stringify(mapped.items, null, 2)),
      h('pre.pb-pre', renderMappedOutputsMarkdown(mapped)));
  };

  return h('div.pb-trial', { data: { k: `${keyPrefix}-panel` } },
    h('div.pb-trial-h',
      h('div',
        h('h3', trial.hasPastSlices ? 'Trial on a past slice' : 'No past slice yet'),
        h('p.pb-trial-sub', summaryText)),
      h('div.pb-bar-acts',
        pickEl,
        onClose ? h('button.icon-btn', { type: 'button', data: { k: `${keyPrefix}-close` }, attrs: { 'aria-label': 'Close trial' }, onclick: onClose }, icon('x')) : null)),
    !trial.validation?.ok && trial.validation?.errors?.length
      ? h('div.pb-err', { attrs: { role: 'alert' } },
          h('b', 'Validation problem: '),
          trial.validation.errors.map((e) => `${e.msg}${e.guarantee ? ` (Guarantee ${e.guarantee}: ${e.alternative})` : ''}`).join(' '))
      : null,
    missingKits.length || missingRoles.length
      ? h('div.pb-err',
          h('b', 'Needed before this can be used. '),
          [
            missingKits.length ? `Kits not installed: ${missingKits.map((k) => `${k.kind}/${k.id}`).join(', ')}` : null,
            missingRoles.length ? `Roles nobody holds yet: ${missingRoles.join(', ')}` : null,
          ].filter(Boolean).join(' · '))
      : null,
    trial.parts?.length
      ? h('div.pb-tags',
          h('small.sx-quiet', 'Changed parts:'),
          trial.parts.map((p) => h('span.tag', `${p.label} · ${p.joint ? 'product + engineering' : (p.owners[0] || 'anyone')}`)))
      : null,
    selected
      ? [
          !trial.hasPastSlices ? h('small.tag', `Current-draft preview · ${selected.title}`) : null,
          h('div.pb-duo',
            h(`div.pb-fbox${selected.saved.pass ? '' : '.fail'}`,
              h('small', 'Saved playbook'),
              h('strong', selected.saved.pass ? 'Ready to hand off' : `${selected.saved.failingCount} ${selected.saved.failingCount === 1 ? 'check' : 'checks'} failing`),
              h('p', selected.saved.pass
                ? `Steps: ${stepNames(selected.saved.steps)}`
                : shortDetail(selected.saved.ready.find((l) => !l.pass)?.detail))),
            h(`div.pb-fbox${selected.proposed.pass ? '' : '.fail'}`,
              h('small', 'Proposed playbook'),
              h('strong', selected.proposed.pass ? 'Ready to hand off' : `${selected.proposed.failingCount} ${selected.proposed.failingCount === 1 ? 'check' : 'checks'} failing`),
              h('p', selected.proposed.pass
                ? `Steps: ${stepNames(selected.proposed.steps)}`
                : shortDetail(selected.failures?.length > 1
                  ? `${selected.failures[0].label}, and ${selected.failures.length - 1} more`
                  : (selected.failures?.[0]?.label ?? selected.proposed.ready.find((l) => !l.pass)?.detail))))),
          diffRows.length ? h('div', h('small.sx-quiet', 'Changed ready-check lines'), h('ul.pb-diff-list', diffRows)) : null,
          failureLinks.length ? h('div', h('small.sx-quiet', 'Failing checks on this slice'), h('ul.pb-diff-list', failureLinks)) : null,
          disclosure({
            key: `${keyPrefix}-spec`,
            summary: selected.specChanged ? 'Before and after spec' : 'Before and after spec (no change)',
            body: specDiffBody,
          }),
          selected.proposed?.mappedOrders
            ? disclosure({
                key: `${keyPrefix}-map`,
                summary: `Mapped work-order payload (${selected.proposed.mappedOrders.tracker})`,
                body: mappedBody,
              })
            : null,
        ]
      : null);
}

// ---------- reusable feature-level helpers (exported for Wave 4 Spec/Ready wiring) ----------

export function slotAnswerPanel(ctx, record, missing) {
  const settings = ctx.state?.get?.()?.project?.settings ?? ctx.project?.()?.settings ?? {};
  const playbook = R.effectivePlaybook(record, settings);
  const slots = playbook.slots ?? [];
  const scenarios = R.scenarios(record, 1);
  const answers = R.slotAnswers(record);
  const list = h('div.pb-list');

  for (const slot of slots) {
    const scopes = slot.level === 'slice'
      ? [{ id: 'slice-1', title: record.title || `Slice ${R.sliceNumber(record)}` }]
      : scenarios.map((s) => ({ id: s.id, title: s.title }));
    for (const sc of scopes) {
      if (missing && (slot.id !== missing.slotId || sc.id !== missing.scopeId)) continue;
      const current = answers[slotAnswerKey(slot.id, sc.id)] ?? null;
      const valIn = h('input.in', { value: current?.value ?? '', placeholder: `Enter ${slot.label.toLowerCase()}`, attrs: { 'aria-label': `${slot.label} value` } });
      const refs = {
        decision: R.allDecisions(record).map((decision) => ({ id: decision.id, name: decision.title })),
        convention: [...(record.stage.ground?.conventions ?? []), ...(record.stage.research?.settled ?? []), ...(record.stage.decisions?.settled ?? [])]
          .map((convention) => ({ id: convention.id, name: convention.text })),
      };
      let refId = current?.refId ?? (refs.decision.some((decision) => decision.id === sc.id) ? sc.id : '');
      const refHost = h('div');
      const naIn = h('input.in', { value: current?.naReason ?? '', placeholder: 'Reason it does not apply', attrs: { 'aria-label': `${slot.label} N/A reason` } });
      let refKind = current?.refKind ?? 'decision';
      const kindHost = h('span');
      const paintKind = () => {
        const options = refs[refKind] ?? [];
        refHost.hidden = refKind === 'na';
        repaint(refHost, options.length
          ? picker(`slot-ref-${slot.id}-${sc.id}`, `${slot.label} reference`, options, refId, (id) => { refId = id; paintKind(); }, { placeholder: refKind === 'decision' ? 'Choose a decision' : 'Choose a team rule' })
          : h('small', refKind === 'decision' ? 'No decision is recorded yet.' : 'No team rule is recorded yet.'));
        repaint(kindHost, picker(`slot-kind-${slot.id}-${sc.id}`, 'Link this detail to', [
          { id: 'decision', name: 'Decision' },
          { id: 'convention', name: 'Team rule' },
          { id: 'na', name: 'Does not apply' },
        ], refKind, (v) => { refKind = v; refId = ''; naIn.hidden = v !== 'na'; valIn.hidden = v === 'na'; paintKind(); }));
      };
      naIn.hidden = refKind !== 'na';
      valIn.hidden = refKind === 'na';
      paintKind();

      const save = async () => {
        try {
          const saved = await ctx.actions.applyOp('setSlotAnswer', {
            slot: slot.id,
            scopeId: sc.id,
            refKind,
            value: valIn.value.trim(),
            refId,
            naReason: naIn.value.trim(),
          });
          if (saved) {
            toast(`${slot.label} saved.`, { quiet: true });
            ctx.drawer?.close();
          }
        } catch (error) {
          toast(error.message, { quiet: true });
        }
      };

      list.append(h('div.pb-add-grid',
        h('b', `${sc.title} · ${slot.label}`),
        h('div.pb-slot-form', kindHost, valIn, refHost, naIn, h('button.btn.sm.pri', { type: 'button', onclick: save }, 'Save detail'))));
    }
  }
  if (!slots.length) return h('p.sx-quiet', 'This playbook defines no extra detail slots.');
  // Each slice answers its own slots (record.js, slotAnswers). One quiet line says why slice 1's answers are gone.
  const n = R.sliceNumber(record);
  if (R.pastSlotAnswers(record).length) {
    ensurePlaybookCss();
    list.prepend(h('p.pb-dep-note', { data: { k: 'slot-earlier' } },
      `${n === 2 ? 'Slice 1’s answers stay with slice 1' : 'Earlier slices’ answers stay with them'}. Slice ${n} answers its own details.`));
  }
  return list;
}

export function departureDialog(ctx) {
  let step = 'layout';
  const reasonIn = h('textarea.ta', { rows: 3 });
  const pickHost = h('span');
  const paintPick = () => {
    repaint(pickHost, picker('dep-step', 'Step to skip', [
      { id: 'layout', name: 'Layout' },
      { id: 'scope', name: 'Scope' },
      { id: 'backlog', name: 'Backlog' },
    ], step, (v) => { step = v; paintPick(); }));
  };
  paintPick();
  dialog({
    title: 'Request to skip a step',
    sub: 'Product and engineering must both approve the request.',
    body: h('div.pb-dlg',
      h('label', h('small', 'Step'), pickHost),
      h('label', h('small', 'Why skip this step?'), reasonIn)),
    actions: [
      { label: 'Cancel', on: (d) => d.close() },
      {
        label: 'Send request',
        primary: true,
        on: async () => {
          const reason = reasonIn.value.trim();
          if (!reason) { reasonIn.focus(); throw new Error('Give a reason for skipping this step.'); }
          if (!await ctx.actions.applyOp('requestDeparture', { step, scope: 'slice-1', reason })) return;
          toast('Request sent. Waiting for product and engineering approval.', { quiet: true });
          return true;
        },
      },
    ],
  });
}

/**
 * Every request to skip a step for the current slice, as a card: why, who asked, each approval it needs and who gave
 * it, and Approve and Turn down for a person whose seat it waits on. Each approval comes from a different person, in
 * their own seat, so a request is never approved by one person alone. A request holds for its own slice only:
 * earlier slices' granted skips are named in one quiet line, so it is clear why the step is back.
 */
export function departureRequests(ctx, record, seat) {
  ensurePlaybookCss();
  const me = getState().me ?? {};
  const list = [...R.sliceDepartures(record)].sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1));
  const past = new Map();
  for (const d of R.pastDepartures(record)) {
    const n = R.departureSlice(record, d);
    const what = d.step ? `skipped ${STEP_NAME[d.step] ?? d.step}` : `set aside ${d.rule}`;
    past.set(n, [...new Set([...(past.get(n) ?? []), what])]);
  }
  const earlier = past.size
    ? h('p.pb-dep-note', { data: { k: 'dep-earlier' } },
      `${[...past].map(([n, list]) => `${n ? `Slice ${n}` : 'An earlier slice'} ${joinWords(list)}`).join('. ')}. A request holds only for the slice it was granted for: slice ${R.sliceNumber(record)} runs the step again unless a new request is approved.`)
    : null;
  return [...list.map((d) => {
    const { what, pending, status, required, approvals, canAct, note } = departureState(d, { seat, name: me.name });
    const forSlice = `for slice ${R.departureSlice(record, d)}`;

    async function decide(decision) {
      if (decision === 'rejected') {
        const sure = await dialog({
          title: 'Turn down this request?',
          sub: `${what} ${forSlice}. The step stays in the playbook for this feature, and the request closes.`,
          actions: [{ label: 'Cancel' }, { label: 'Turn down', primary: true, on: () => true }],
        });
        if (!sure) return;
      }
      const done = await ctx.actions.applyOp('approveDeparture', d.id, decision);
      if (!done) return;
      const after = done.departures?.find((x) => x.id === d.id);
      toast(decision === 'rejected' ? 'Request turned down.' : after?.status === 'approved' ? `Approved. ${STEP_NAME[d.step] ?? 'The step'} is skipped ${forSlice}.` : `Approved as ${roleName(seat).toLowerCase()}. It needs one more person.`, { quiet: true });
    }

    return h(`div.pb-dep${pending ? '' : d.status === 'approved' ? '.done' : '.off'}`, { data: { dep: d.id } },
      h('div.pb-dep-h', h('b', `${what} ${forSlice}`), h(`span.tag${pending ? '.ink' : ''}`, status)),
      h('p.pb-dep-why', d.reason),
      h('small.pb-dep-by', `Asked by ${d.requested?.by ?? 'someone'}, ${roleName(d.requested?.seat ?? 'product').toLowerCase()}, ${relTime(d.requested?.at)}`),
      d.status === 'rejected'
        ? h('small.pb-dep-by', `Turned down by ${d.rejected?.by ?? 'someone'}, ${relTime(d.rejected?.at)}.`)
        : h('ul.pb-dep-roles', required.map((r) => {
          const a = approvals[r];
          return h('li', h('i.dc-st', { data: { s: a ? 'done' : 'open' } }), h('span', h('b', roleName(r)), h('small', a ? `Approved by ${a.by}, ${relTime(a.at)}` : 'Not yet')));
        })),
      note ? h('p.pb-dep-note', note) : null,
      canAct ? h('div.pb-dep-acts',
        h('button.btn.sm', { type: 'button', data: { k: `dep-no-${d.id}` }, onclick: () => decide('rejected') }, 'Turn down'),
        h('button.btn.sm.pri', { type: 'button', data: { k: `dep-yes-${d.id}` }, onclick: () => decide('approved') }, `Approve as ${roleName(seat).toLowerCase()}`)) : null);
  }), earlier].filter(Boolean);
}

// ---------- main Settings -> Playbook section ----------

export function playbookSection(ctx) {
  ensurePlaybookCss();
  registerPlaybookApi();

  const { el, body } = sectionBox({
    id: 'playbook',
    title: 'Playbook',
    file: 'playout.json',
    lead: 'The part of how you work that the app checks. Wording, tone and standards go in AGENTS.md.',
  });
  const draft = () => ctx.drafts().settings;
  const pb = () => draft().now.playbook ?? {};
  const set = (key, value) => draft().set(['playbook', key], value);

  // Live server data for proposals, roles, and trial preview
  let serverData = { proposals: [], roles: {}, invites: [], loadedFor: null, loading: false };
  let trialState = { loading: false, result: null, error: null, snapshotId: null };
  let busyAction = null;

  const plain = h('p.pb-plain');
  const steps = h('ol.pb-steps');
  const skipBox = h('div');
  const facts = h('div');
  const states = h('div');
  const signoff = h('div.pb-sign');
  const slotsBox = h('div.pb-list');
  const checklistsBox = h('div.pb-check-group');
  const budgetBox = h('div.pb-budget');
  const templates = h('div.pb-tpls', { attrs: { role: 'radiogroup', 'aria-label': 'Spec template' } });
  const missing = h('div.pb-unknown');
  const word = (key, standard) => {
    const input = h('input.in.pb-word', { maxLength: 30, attrs: { 'aria-label': `Your word for ${standard}`, placeholder: standard } });
    input.addEventListener('input', () => draft().set(['playbook', 'words', key], input.value.trim() || undefined));
    return input;
  };
  const wordSlice = word('slice', 'slice');
  const wordOrder = word('work order', 'work order');
  const wordSample = h('small');
  const accept = h('div');
  const inflight = h('div');
  const backers = h('div');
  const rulesBox = h('div.pb-list');
  const outputsBox = h('div.pb-list');
  const notesBox = h('div.pb-list');
  const stop = h('div.pb-stop');
  const stopIn = h('input.in', { maxLength: 200, attrs: { 'aria-label': 'A new reason to stop and ask', placeholder: 'A date or week rule is unclear' } });
  const stopAdd = () => {
    const text = stopIn.value.trim();
    if (!text) return stopIn.focus();
    const list = pb().stop ?? [];
    if (!list.includes(text)) set('stop', [...list, text]);
    stopIn.value = '';
    stopIn.focus();
  };
  stopIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); stopAdd(); } });
  const stopRow = h('div.sx-inline', stopIn, h('button.btn.sm', { type: 'button', onclick: stopAdd }, 'Add'));

  // Slot add controls
  let newSlotLevel = 'scenario';
  let newSlotReaders = ['engineering'];
  let newSlotSizes = ['feature'];
  const slotLabelIn = h('input.in', { maxLength: 80, attrs: { 'aria-label': 'Slot label', placeholder: 'Analytics event' } });
  const slotAddForm = h('div.pb-add-grid');

  // Backing rule add controls
  let newRuleWhen = 'screen';
  let newRuleExtra = ['design'];
  const ruleAddForm = h('div.pb-add-grid');

  // Writing note add controls
  const noteIn = h('input.in', { maxLength: 240, attrs: { 'aria-label': 'New writing note', placeholder: 'Keep scenario prose under two sentences.' } });
  const addNote = () => {
    const text = noteIn.value.trim();
    if (!text) return noteIn.focus();
    const list = pb().writingNotes ?? [];
    set('writingNotes', [...list, { id: `note-${list.length + 1}`, text }]);
    noteIn.value = '';
  };
  noteIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addNote(); } });
  const noteRow = h('div.sx-inline', noteIn, h('button.btn.sm', { type: 'button', data: { k: 'pb-add-note' }, onclick: addNote }, 'Add note'));

  // Studio panel mounted OUTSIDE disabled <fieldset> so visitors can run trials, propose, approve, and claim invites.
  const studio = h('div.pb-studio');
  const studioBar = h('div.pb-bar');
  const trialHost = h('div');
  const proposalsHost = h('div.pb-props');
  const inviteHost = h('div');
  studio.append(studioBar, trialHost, proposalsHost, inviteHost);
  // Each part a check can hold against the playbook, marked where it is shown.
  Object.entries({ steps, skipWhen: skipBox, facts, required_states: states, signoff, slots: slotsBox, checklists: checklistsBox,
    maxLines: budgetBox, template: templates, inflight, backers, backingRules: rulesBox, outputs: outputsBox, writingNotes: notesBox, stop })
    .forEach(([key, el]) => { el.dataset.block = `playbook.${key}`; });

  body.append(
    missing,
    plain,
    h('div.sx-sub', 'Steps, in order'),
    steps,
    row('Conditional skips', 'Screenless skips Layout after Decide and includes surfaces and permission flows.', skipBox),
    row('Facts to find', 'What research has to settle before the first decision. Owned by product.', facts),
    row('Decision checklists', 'Checkable definition of ready per size of change. Owned by product and engineering.', checklistsBox),
    row('Detail profile slots', 'Required slots filled by a decision, convention, or justified N/A. Owned by engineering.', slotsBox, slotAddForm),
    row('Length limit', 'Optional rendered line budget at a fixed export width. Owned by engineering.', budgetBox),
    row('Required states', 'Every screen decision says what happens in each. Owned by engineering.', states),
    row('Sign-off areas', 'A choice that touches one waits for a named engineer. Owned by engineering.', signoff),
    h('div.sx-sub', 'Spec template'),
    templates,
    h('p.sx-quiet.pb-tpl-note', 'To write your own, copy one and edit it. Saved under .playout/templates/. Owned by product and engineering.'),
    row('Your words', 'Used in the spec and work orders instead of ours.', h('div.pb-words', h('label', h('span', 'slice'), wordSlice), h('label', h('span', 'work order'), wordOrder)), wordSample),
    row('Engineer accepts a hand-off', 'On: work orders are released only when a named engineer accepts the slice.', accept),
    row('Work orders in flight', 'The most the plan starts at once.', inflight),
    row('Who backs a change', 'Distinct people must back each required role on the same outcome. Owned by lead.', backers, ruleAddForm),
    row('Output mapping', 'Declared tracker fields and harness files beside open-format exports. Owned by engineering.', outputsBox),
    row('Writing notes', 'Uncheckable guidance stored explicitly as Writing note.', notesBox, noteRow),
    row('Stop and ask', 'Added to every agent brief, after the built-in reasons.', stop, stopRow),
  );
  el.append(studio);

  // ---------- data loading ----------

  async function refreshServer(force = false) {
    const project = ctx.project();
    if (!project?.id) return;
    if (!force && (serverData.loadedFor === project.id || serverData.loading)) return;
    serverData.loading = true;
    try {
      const data = await api.playbook.proposals(project.id);
      serverData = {
        proposals: data.proposals ?? [],
        roles: data.roles ?? {},
        invites: data.invites ?? [],
        loadedFor: project.id,
        loading: false,
      };
    } catch {
      serverData.loading = false;
    }
    paintStudio();
    paintBackers();
  }

  // ---------- trial, import, export, proposals ----------

  async function runTrial(snapshotId = trialState.snapshotId) {
    const project = ctx.project();
    if (!project?.id) return;
    trialState = { ...trialState, loading: true, error: null, snapshotId };
    paintTrial();
    try {
      const res = await api.playbook.preview(project.id, {
        playbook: pb(),
        unit: draft().now.unit,
        allowance: draft().now.allowance,
        base: project.revision,
        ...(snapshotId ? { snapshotId } : {}),
      });
      trialState = { loading: false, result: res, error: null, snapshotId: res.selectedId };
    } catch (error) {
      // Fallback to local pure simulator if route is unavailable
      const records = featureRecords(project, () => {});
      const local = records ? simulateLocalTrial(records, project.settings, draft().now, { selectedId: snapshotId }) : null;
      if (local) trialState = { loading: false, result: local, error: null, snapshotId: local.selectedId };
      else trialState = { loading: false, result: null, error: error.message, snapshotId };
    }
    paintTrial();
  }

  function openCompareDialog() {
    const project = ctx.project();
    if (!project?.id) return;
    let selectedPreset = PLAYBOOK_PRESETS[0].id;
    let mode = 'preset';
    let bundleText = '';
    let previewData = null;
    let previewError = null;
    let loading = false;

    const container = h('div.pb-dlg');
    const pasteArea = h('textarea.ta.mono', { rows: 6, placeholder: 'Paste an exported playbook bundle JSON here.' });
    pasteArea.addEventListener('input', () => { bundleText = pasteArea.value; });

    async function runCompare(createProposal = false) {
      loading = true;
      previewError = null;
      paintDlg();
      try {
        let payload;
        if (mode === 'preset') {
          payload = { presetId: selectedPreset, createProposal, base: project.revision };
        } else {
          let parsed;
          try { parsed = JSON.parse(bundleText); } catch { throw new Error('Bundle text is not valid JSON.'); }
          payload = { bundle: parsed, createProposal, base: project.revision };
        }
        if (ctx.readOnly()) {
          // Visitors use read-only preview endpoint
          const res = await api.playbook.preview(project.id, mode === 'preset' ? { presetId: selectedPreset } : { bundle: payload.bundle });
          previewData = { ok: res.validation?.ok !== false, diff: res.fieldDiff ?? [], parts: res.parts ?? [], missingBindings: res.missingBindings, trial: res };
        } else {
          previewData = await api.playbook.importBundle(project.id, payload);
          if (createProposal && previewData.proposal) {
            toast('Playbook proposal created for review and backing.', { quiet: true });
            await refreshServer(true);
          }
        }
      } catch (error) {
        previewError = error.message;
      }
      loading = false;
      paintDlg();
    }

    function paintDlg() {
      const modePick = h('div.seg', { attrs: { role: 'radiogroup', 'aria-label': 'Playbook source' } },
        h(`button${mode === 'preset' ? '.on' : ''}`, { type: 'button', onclick: () => { mode = 'preset'; previewData = null; paintDlg(); } }, 'Starting presets'),
        h(`button${mode === 'bundle' ? '.on' : ''}`, { type: 'button', onclick: () => { mode = 'bundle'; previewData = null; paintDlg(); } }, 'Team JSON bundle'));

      const sourceBody = mode === 'preset'
        ? h('div.pb-presets', PLAYBOOK_PRESETS.map((pr) => h(`button.pb-preset${selectedPreset === pr.id ? '.on' : ''}`, {
            type: 'button', data: { k: `preset-${pr.id}` },
            onclick: () => { selectedPreset = pr.id; previewData = null; paintDlg(); },
          }, h('b', pr.label), h('small', pr.description))))
        : h('div.pb-dlg',
            h('p.sx-quiet', 'Paste an exported JSON bundle from another team. Accounts, identities, roots, commands, and tokens are excluded.'),
            pasteArea);

      const diffEl = previewData
        ? h('div.pb-dlg',
            previewData.ok === false && previewData.errors?.length
              ? h('div.pb-err', previewData.errors.map((e) => e.msg).join(' '))
              : null,
            previewData.diff?.length
              ? h('ul.pb-diff-list', previewData.diff.map((d) => h('li',
                  h('span', h('b', d.label), `: ${d.before} → ${d.after}`),
                  h('span.tag', d.joint ? 'product + engineering' : (d.owners[0] || 'anyone')))))
              : h('p.sx-quiet', 'No differences from the saved playbook.'),
            previewData.trial ? renderTrialPanel(project.id, previewData.trial, { keyPrefix: 'pb-cmp' }) : null)
        : null;

      repaint(container,
        modePick,
        sourceBody,
        h('div.pb-bar-acts',
          h(`button.btn.sm.pri${loading ? '.busy' : ''}`, { type: 'button', data: { k: 'pb-cmp-run' }, disabled: loading, onclick: () => runCompare(false) }, 'Compare & try on past slice'),
          !ctx.readOnly() && previewData?.ok && previewData?.diff?.length
            ? h(`button.btn.sm${loading ? '.busy' : ''}`, { type: 'button', data: { k: 'pb-cmp-propose' }, disabled: loading, onclick: () => runCompare(true) }, 'Create proposal for backing')
            : null),
        previewError ? h('div.pb-err', { attrs: { role: 'alert' } }, previewError) : null,
        diffEl);
    }

    paintDlg();
    dialog({
      title: 'Compare or start from a playbook',
      sub: 'Presets and imported bundles go through schema validation, named field diff, past-slice trial, and part approval.',
      wide: true,
      body: container,
      actions: [{ label: 'Close', on: (d) => d.close() }],
    });
  }

  async function proposeCurrentDraft() {
    const project = ctx.project();
    if (!project?.id) return;
    const reasonIn = h('input.in', { placeholder: 'Why this playbook change helps the team', value: '' });
    const titleIn = h('input.in', { placeholder: 'Proposal title', value: 'Update playbook rules' });
    dialog({
      title: 'Propose playbook change',
      sub: 'Saves a bounded proposal for part owners to review and approve. Nothing changes until applied.',
      body: h('div.pb-dlg',
        h('label', h('small', 'Title'), titleIn),
        h('label', h('small', 'Reason'), reasonIn)),
      actions: [
        { label: 'Cancel', on: (d) => d.close() },
        {
          label: 'Submit proposal',
          primary: true,
          on: async (d) => {
            await api.playbook.createProposal(project.id, {
              title: titleIn.value.trim() || 'Playbook update',
              reason: reasonIn.value.trim() || 'Proposed playbook change.',
              playbook: pb(),
              unit: draft().now.unit,
              base: project.revision,
              requestId: newRequestId('pb-prop'),
            });
            toast('Playbook proposal saved for approval.', { quiet: true });
            d.close();
            await refreshServer(true);
          },
        },
      ],
    });
  }

  async function approveProposalAction(proposal, outcome) {
    const project = ctx.project();
    if (!project?.id || busyAction) return;
    busyAction = proposal.id;
    paintProposals();
    try {
      await api.playbook.approveProposal(project.id, proposal.id, {
        outcome,
        proposalDigest: proposal.digest,
        base: proposal.digest,
        requestId: newRequestId('pb-appr'),
      });
      toast(outcome === 'approve' ? `Approved as ${ctx.me()?.seat ?? 'current seat'}.` : 'Proposal rejected.', { quiet: true });
      await refreshServer(true);
    } catch (error) {
      toast(error.message, { quiet: true, ms: 5000 });
    }
    busyAction = null;
    paintProposals();
  }

  async function applyProposalAction(proposal) {
    const project = ctx.project();
    if (!project?.id || busyAction) return;
    busyAction = proposal.id;
    paintProposals();
    try {
      const res = await api.playbook.applyProposal(project.id, proposal.id, {
        base: project.revision,
        proposalDigest: proposal.digest,
        requestId: newRequestId('pb-apply'),
      });
      await actions.openProject(project.id, { quiet: true });
      const pinned = res.pinnedFeatures?.length ? ` Pinned ${res.pinnedFeatures.length} active slice(s) to the previous rules.` : '';
      toast(`Applied for the next slice.${pinned}`, { quiet: true, ms: 5000 });
      await refreshServer(true);
    } catch (error) {
      toast(error.message, { quiet: true, ms: 5000 });
    }
    busyAction = null;
    paintProposals();
  }

  function openMappedPreview() {
    const project = ctx.project();
    const records = featureRecords(project, () => {});
    const sample = (records ?? []).find((f) => f.record?.stage?.plan || f.record?.stage?.decisions)?.record;
    const mapped = sample ? mapWorkOrders(sample, draft().now) : null;
    dialog({
      title: 'Mapped work-order preview',
      sub: 'Configured output fields are written beside open-format exports. No tracker account is connected.',
      wide: true,
      body: mapped
        ? h('div.pb-dlg',
            h('p.sx-quiet', `Slice: ${sample.title} · ${mapped.tracker} · ${mapped.format}`),
            h('pre.pb-pre', JSON.stringify(mapped.items, null, 2)),
            h('pre.pb-pre', renderMappedOutputsMarkdown(mapped)))
        : h('p.sx-quiet', 'Add a decided feature or enable output mapping to preview mapped work orders.'),
      actions: [{ label: 'Close', on: (d) => d.close() }],
    });
  }

  // ---------- step controls ----------

  function move(id, by) {
    const list = [...(pb().steps ?? STEPS.map((s) => s.id))];
    const i = list.indexOf(id), j = i + by;
    if (i < 0 || j < 1 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    set('steps', list);
  }

  function flipStep(id, on) {
    const list = pb().steps ?? STEPS.map((s) => s.id);
    if (!on) return set('steps', list.filter((x) => x !== id));
    const usual = STEPS.map((s) => s.id);
    const before = usual.slice(0, usual.indexOf(id)).filter((x) => list.includes(x)).at(-1);
    const next = [...list];
    next.splice(before ? next.indexOf(before) + 1 : 0, 0, id);
    set('steps', next);
  }

  function paintSteps() {
    const on = pb().steps ?? STEPS.map((s) => s.id);
    const off = STEPS.filter((s) => !on.includes(s.id));
    const all = [...on.map((id) => STEPS.find((s) => s.id === id) ?? { id, name: id, what: 'A step this app does not know.' }), ...off];
    repaint(steps, all.map((s) => {
      const isOn = on.includes(s.id);
      const i = on.indexOf(s.id);
      return h(`li.pb-step${isOn ? '' : '.off'}`, { data: { step: s.id } },
        h('i.num', isOn ? String(i + 1) : '-'),
        h('div.pb-step-t', h('b', s.name), h('span', s.what, s.locked ? h('em', ` Stays on. ${s.locked}`) : null)),
        h('div.pb-step-a',
          isOn && s.id !== 'brief' ? [
            h('button.pb-mv.up', { type: 'button', data: { k: `up-${s.id}` }, disabled: i <= 1, attrs: { 'aria-label': `Move ${s.name} earlier` }, onclick: () => move(s.id, -1) }, icon('chev')),
            h('button.pb-mv', { type: 'button', data: { k: `down-${s.id}` }, disabled: i >= on.length - 1, attrs: { 'aria-label': `Move ${s.name} later` }, onclick: () => move(s.id, 1) }, icon('chev')),
          ] : null,
          s.locked ? h('i.tag', 'always') : toggle(`step-${s.id}`, s.name, isOn, (v) => flipStep(s.id, v))));
    }));
  }

  function paintPlain() {
    const p = pb();
    const on = (p.steps ?? STEPS.map((s) => s.id)).map((id) => STEPS.find((s) => s.id === id)?.name ?? id);
    const asked = FACT_KINDS.filter((f) => f.locked || (p.facts ?? []).includes(f.id)).map((f) => f.name);
    const required = REQUIRED_STATES.filter((s) => (p.required_states ?? []).includes(s.id)).map((s) => s.name);
    const signs = (p.signoff ?? []).map(flagName);
    const slice = p.words?.slice || 'slice';
    const slotsCount = (p.slots ?? []).length;
    const screenlessOn = (p.skipWhen ?? []).some((r) => r.step === 'layout' && r.when === 'screenless');
    repaint(plain,
      h('span', `A feature goes ${on.join(', then ')}. `),
      screenlessOn ? h('span', 'Layout is skipped when decisions have no screens or surfaces. ') : null,
      h('span', `Research settles ${lower(asked)} first. `),
      slotsCount ? h('span', `Detail profile checks ${slotsCount} required ${slotsCount === 1 ? 'slot' : 'slots'}. `) : null,
      h('span', required.length ? `Every screen says what it shows when ${lower(required.map((r) => ({ Empty: 'empty', Loading: 'loading', Error: 'something fails', Offline: 'offline' })[r]))}. ` : 'No state is required. '),
      h('span', signs.length ? `Engineering signs off ${lower(signs)}. ` : 'Nothing needs a sign-off. '),
      h('span', ctx.project() && isMissing(ctx, p.template ?? 'gwt') ? 'The spec cannot be written: its template is missing. '
        : isOwnTemplate(p.template) ? `The spec is written with your own template, ${templateName(p.template)}. ` : `The spec is written as ${templateName(p.template)}. `),
      h('span', p.acceptance === false ? `A handed-off ${slice} releases its work at once.` : `A handed-off ${slice} waits for an engineer to accept it.`));
  }

  function paintSkips() {
    const list = pb().skipWhen ?? [];
    const hasScreenless = list.some((r) => r.step === 'layout' && r.when === 'screenless');
    const toggleScreenless = (on) => {
      const next = list.filter((r) => !(r.step === 'layout' && r.when === 'screenless'));
      if (on) next.push({ step: 'layout', when: 'screenless' });
      set('skipWhen', next.length ? next : undefined);
    };
    repaint(skipBox,
      toggle('skip-screenless', 'Skip Layout for screenless slices', hasScreenless, toggleScreenless),
      h('small.sx-quiet', hasScreenless
        ? 'Layout stays pending until Decide runs, then skips if no screen, surface, or permission flow applies.'
        : 'Layout runs for every slice unless a per-feature departure is approved.'));
  }

  function paintSlots() {
    const dis = ctx.readOnly();
    const list = pb().slots ?? [];
    repaint(slotsBox,
      list.length
        ? list.map((slot, i) => h('div.pb-item',
            h('div.pb-item-main',
              h('b', slot.label),
              h('small', `${slot.level} · sizes: ${(slot.sizes ?? FEATURE_SIZES).join(', ')} · readers: ${(slot.readers ?? ['all']).join(', ')}`)),
            dis ? null : h('button.pb-x', {
              type: 'button',
              data: { k: `slot-rm-${i}` },
              attrs: { 'aria-label': `Remove slot ${slot.label}` },
              onclick: () => {
                const next = list.filter((_, k) => k !== i);
                set('slots', next.length ? next : undefined);
              },
            }, icon('x'))))
        : h('span.sx-quiet', 'No custom detail slots yet.'));

    slotAddForm.hidden = dis;
    if (!dis) {
      const addSlot = () => {
        const label = slotLabelIn.value.trim();
        if (!label) return slotLabelIn.focus();
        const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `slot-${list.length + 1}`;
        if (list.some((s) => s.id === id)) return toast(`Slot "${id}" already exists.`, { quiet: true });
        set('slots', [...list, { id, label, level: newSlotLevel, sizes: [...newSlotSizes], readers: [...newSlotReaders] }]);
        slotLabelIn.value = '';
      };
      repaint(slotAddForm,
        h('div.pb-add-row',
          slotLabelIn,
          picker('pb-slot-level', 'Slot level', SLOT_LEVELS.map((l) => ({ id: l, name: l })), newSlotLevel, (v) => { newSlotLevel = v; paintSlots(); }),
          h('button.btn.sm', { type: 'button', data: { k: 'pb-slot-add' }, onclick: addSlot }, 'Add slot')),
        h('div.pb-add-row',
          h('small.sx-quiet', 'Sizes:'),
          chips('slot-sz', FEATURE_SIZES.map((s) => ({ id: s, name: s, on: newSlotSizes.includes(s) })), (id, on) => {
            newSlotSizes = on ? [...new Set([...newSlotSizes, id])] : newSlotSizes.filter((x) => x !== id);
            if (!newSlotSizes.length) newSlotSizes = [id];
            paintSlots();
          }),
          h('small.sx-quiet', 'Readers:'),
          chips('slot-rd', SLOT_READERS.filter((r) => r !== 'all').map((r) => ({ id: r, name: r, on: newSlotReaders.includes(r) })), (id, on) => {
            newSlotReaders = on ? [...new Set([...newSlotReaders, id])] : newSlotReaders.filter((x) => x !== id);
            if (!newSlotReaders.length) newSlotReaders = [id];
            paintSlots();
          })));
    }
  }

  function paintChecklists() {
    const lists = pb().checklists ?? {};
    const allIds = Object.keys(CHECKLIST_ITEMS);
    repaint(checklistsBox, FEATURE_SIZES.map((size) => {
      const active = lists[size] ?? [];
      return h('div.pb-check-size',
        h('small', `${size} checklist`),
        chips(`chk-${size}`, allIds.map((id) => ({
          id,
          name: CHECKLIST_ITEMS[id].label,
          title: CHECKLIST_ITEMS[id].description,
          on: active.includes(id),
        })), (id, on) => {
          const nextForSize = on ? [...new Set([...active, id])] : active.filter((x) => x !== id);
          const next = { ...lists, [size]: nextForSize };
          if (!nextForSize.length) delete next[size];
          set('checklists', Object.keys(next).length ? next : undefined);
        }));
    }));
  }

  function paintBudget() {
    const ml = pb().maxLines ?? {};
    const dis = ctx.readOnly();
    const specIn = h('input.in', { type: 'number', min: 10, max: 2000, value: ml.spec ?? '', disabled: dis, placeholder: 'Off', attrs: { 'aria-label': 'Maximum spec lines' } });
    const widthIn = h('input.in', { type: 'number', min: 40, max: 160, value: ml.width ?? 80, disabled: dis, attrs: { 'aria-label': 'Wrap width columns' } });
    const commit = () => {
      const spec = specIn.value.trim() ? Math.round(Number(specIn.value)) : undefined;
      const width = widthIn.value.trim() ? Math.round(Number(widthIn.value)) : 80;
      if (!spec) return set('maxLines', undefined);
      set('maxLines', { ...ml, spec, width, label: `${spec} lines at ${width} chars` });
    };
    specIn.addEventListener('change', commit);
    widthIn.addEventListener('change', commit);
    repaint(budgetBox,
      h('label', 'Spec lines', specIn),
      h('label', 'At column width', widthIn),
      h('small.sx-quiet', ml.spec ? `Fails ready check above ${ml.spec} lines at ${ml.width ?? 80} chars.` : 'No maximum line budget set.'));
  }

  function paintBackers() {
    const dis = ctx.readOnly();
    const me = ctx.me();
    const isLead = !dis && holds(me?.seat, ['lead']);
    const p = pb();
    const who = p.backers ?? ['product', 'engineering'];
    const rules = Array.isArray(p.backingRules) ? p.backingRules : [];
    const rulesWrong = playbookProblems({ backingRules: p.backingRules }).length > 0;
    const roleEntries = Object.entries(serverData.roles ?? {});

    const rolesPanel = disclosure({
      key: 'pb-roles-dz',
      cls: 'pb-roles-box',
      summary: `Custom backing role assignments (${roleEntries.reduce((n, [, l]) => n + l.length, 0)})`,
      body: () => {
        const roleIn = h('input.in', { placeholder: 'design or qa', value: 'design', attrs: { 'aria-label': 'Custom role' } });
        const labelIn = h('input.in', { placeholder: 'Backer label (e.g. Sam)', attrs: { 'aria-label': 'Backer label' } });
        const inviteResult = h('div');

        const issueInvite = async () => {
          try {
            const res = await api.playbook.createInvite(ctx.project().id, { role: roleIn.value.trim(), label: labelIn.value.trim() });
            repaint(inviteResult, h('div.pb-wait',
              h('span', h('b', `Invite code for ${res.invite.role}: `), h('code', res.code)),
              h('button.btn.sm', { type: 'button', onclick: async () => { await copyText(res.code); toast('Invite code copied.', { quiet: true }); } }, 'Copy code')));
            await refreshServer(true);
          } catch (error) {
            toast(error.message, { quiet: true });
          }
        };

        return h('div.pb-roles-in',
          roleEntries.length
            ? roleEntries.map(([role, list]) => h('div.pb-item',
                h('div.pb-item-main',
                  h('b', role),
                  h('small', list.length ? list.map((e) => `${e.label} (${e.identity})`).join(', ') : 'No assigned identity yet.'))))
            : h('span.sx-quiet', 'No custom roles assigned yet. Core product and engineering seats always apply.'),
          isLead
            ? h('div.pb-add-row',
                roleIn,
                labelIn,
                h('button.btn.sm', { type: 'button', data: { k: 'pb-issue-invite' }, onclick: issueInvite }, 'Issue backer invite'))
            : h('small.sx-quiet', 'Only the owner in the lead seat can assign custom roles or issue backer invites.'),
          inviteResult);
      },
    });

    // A list that is not a list of rules still shows, with a way out, so Show me lands somewhere.
    const removeAll = dis ? null : h('button.pb-x', { type: 'button', data: { k: 'rule-rm-all' }, attrs: { 'aria-label': 'Remove the backing rules' }, onclick: () => set('backingRules', undefined) }, icon('x'));
    repaint(rulesBox, p.backingRules !== undefined && !Array.isArray(p.backingRules)
      ? h('div.pb-item', h('div.pb-item-main', h('b', 'Backing rules'), h('small', 'Not a list of rules in playout.json.')), removeAll)
      : rules.map((r, i) => h('div.pb-item',
      h('div.pb-item-main',
        h('b', `When: ${r?.when}`),
        h('small', `Required roles: ${Array.isArray(r?.roles) ? r.roles.join(', ') : 'none'}`)),
      dis ? null : h('button.pb-x', {
        type: 'button',
        data: { k: `rule-rm-${i}` },
        attrs: { 'aria-label': `Remove backing rule ${r?.when}` },
        onclick: () => {
          const next = rules.filter((_, k) => k !== i);
          set('backingRules', next.length ? next : undefined);
        },
      }, icon('x')))));
    rulesBox.hidden = !rules.length && !rulesWrong;
    repaint(backers,
      h('div.chips', who.map((s) => h('span.chip.on.lock', s.replace(/^./, (c) => c.toUpperCase())))),
      h('button.lk.pb-why', {
        type: 'button',
        data: { k: 'why-backers' },
        onclick: () => toast(`"${GUARANTEES[4]}" Two distinct people must back each agreed change.`, { quiet: true, ms: 5200 }),
      }, 'Why two distinct people stay fixed'),
      rulesBox,
      rolesPanel);

    ruleAddForm.hidden = dis;
    if (!dis) {
      const newRule = () => ({ id: `rule-${newRuleWhen}-${rules.length + 1}`, when: newRuleWhen, roles: [...new Set(['product', 'engineering', ...newRuleExtra])] });
      // Held until the rule would pass the playbook's own checks, so Add rule never adds a problem.
      const ruleValid = () => !playbookProblems({ backingRules: [...rules, newRule()] }).length;
      const addRule = () => set('backingRules', [...rules, newRule()]);
      const extra = chips('rule-extra', ['design', 'qa'].map((r) => ({ id: r, name: r, on: newRuleExtra.includes(r) })), (id, on) => {
        newRuleExtra = on ? [...new Set([...newRuleExtra, id])] : newRuleExtra.filter((x) => x !== id);
        paintBackers();
      });
      repaint(ruleAddForm,
        h('div.pb-add-row',
          h('small.sx-quiet', 'Extra rule when:'),
          picker('pb-rule-when', 'Backing predicate', BACKING_WHEN.map((w) => ({ id: w, name: w })), newRuleWhen, (v) => { newRuleWhen = v; paintBackers(); }),
          extra,
          held(h('button.btn.sm', { type: 'button', data: { k: 'pb-rule-add' }, onclick: addRule }, 'Add rule'), { ready: ruleValid, missing: () => [{ el: rulesWrong ? rulesBox : extra, fixed: ruleValid }] })));
    }
  }

  function paintOutputs() {
    const dis = ctx.readOnly();
    const out = pb().outputs ?? {};
    const fields = out.fields ?? { title: 'title', body: 'scenarioMarkdown', estimate: 'size' };
    const patch = (next) => set('outputs', Object.keys(next).length ? next : undefined);
    const setField = (targetKey, sourceField) => patch({
      format: out.format ?? 'tracker-json',
      tracker: out.tracker ?? 'GitHub',
      harness: out.harness ?? 'work-order-md',
      ...out,
      fields: { ...fields, [targetKey]: sourceField },
    });

    repaint(outputsBox,
      h('div.pb-out-grid',
        picker('pb-out-fmt', 'Output format', OUTPUT_FORMATS.map((id) => ({ id, name: id })), out.format ?? 'open-md', (v) => patch({ ...out, format: v, fields }), { disabled: dis }),
        picker('pb-out-trk', 'Tracker', OUTPUT_TRACKERS.map((id) => ({ id, name: id })), out.tracker ?? 'GitHub', (v) => patch({ ...out, tracker: v, fields }), { disabled: dis }),
        picker('pb-out-har', 'Harness output', OUTPUT_HARNESSES.map((id) => ({ id, name: id })), out.harness ?? 'work-order-md', (v) => patch({ ...out, harness: v, fields }), { disabled: dis }),
        h('button.btn.sm', { type: 'button', data: { k: 'pb-out-preview' }, onclick: openMappedPreview }, 'Preview mapped issue')),
      h('div.pb-map-list', Object.entries(fields).map(([k, src]) => h('div.pb-map-row',
        h('code', k),
        h('span', '<-'),
        picker(`pb-map-${k}`, `Source for ${k}`, OUTPUT_SOURCE_FIELDS.map((f) => ({ id: f, name: f })), src, (v) => setField(k, v), { disabled: dis }),
        dis ? h('span') : h('button.pb-x', {
          type: 'button',
          attrs: { 'aria-label': `Remove mapping ${k}` },
          onclick: () => {
            const nextFields = { ...fields };
            delete nextFields[k];
            patch({ ...out, fields: nextFields });
          },
        }, icon('x'))))));
  }

  function paintNotes() {
    const dis = ctx.readOnly();
    const list = pb().writingNotes ?? [];
    repaint(notesBox, list.length
      ? list.map((item, i) => {
          const text = typeof item === 'string' ? item : item.text;
          return h('div.pb-item',
            h('div.pb-item-main', h('span.tag', 'Writing note'), h('span', text)),
            dis ? null : h('button.pb-x', {
              type: 'button',
              data: { k: `note-rm-${i}` },
              attrs: { 'aria-label': `Remove note ${text}` },
              onclick: () => {
                const next = list.filter((_, k) => k !== i);
                set('writingNotes', next.length ? next : undefined);
              },
            }, icon('x')));
        })
      : h('span.sx-quiet', 'No writing notes yet. Uncheckable requests belong here, never in ready checks.'));
    noteRow.hidden = dis;
  }

  function paintTrial() {
    const project = ctx.project();
    if (!project?.id) return;
    if (trialState.loading) {
      repaint(trialHost, h('div.pb-trial', h('p.pb-trial-sub', 'Running playbook trial on past slices...')));
      return;
    }
    if (trialState.error) {
      repaint(trialHost, h('div.pb-err', { attrs: { role: 'alert' } }, trialState.error));
      return;
    }
    repaint(trialHost, trialState.result
      ? renderTrialPanel(project.id, trialState.result, {
          onPickSnapshot: (id) => runTrial(id),
          onClose: () => { trialState = { loading: false, result: null, error: null, snapshotId: null }; paintTrial(); },
        })
      : null);
  }

  function paintProposals() {
    const project = ctx.project();
    const me = ctx.me();
    const open = (serverData.proposals ?? []).filter((p) => p.status === 'open' || p.status === 'approved');
    if (!open.length) {
      repaint(proposalsHost, null);
      return;
    }

    repaint(proposalsHost,
      h('div.sx-sub', 'Open playbook proposals'),
      open.map((prop) => {
        const approvers = (prop.approvals ?? []).filter((a) => a.outcome === 'approve');
        // The Owner holds every part's seat and applies alone (PL-612): nothing is missing and nobody is waited for.
        const owner = me?.seat === 'owner';
        const missing = owner ? [] : prop.missingApprovals ?? [];
        const canApprove = missing.some((item) => item.needs.includes(me?.seat));
        const needsSecond = missing.some((item) => item.needs.includes('second-person')
          || (item.needs.length === 1 && prop.parts?.some((part) => part.id === item.part && part.joint)));
        const canApply = !ctx.readOnly() && (prop.readyToApply || owner);
        const shareUrl = me?.share?.url;
        return h('div.pb-prop', { data: { proposal: prop.id } },
          h('div.pb-prop-h',
            h('div',
              h('b', prop.title),
              h('small', `Proposed by ${prop.created?.by ?? 'team'} (${prop.created?.seat ?? 'product'}) · ${prop.reason}`)),
            h('div.pb-tags',
              prop.trial?.noHistoricalTrial ? h('span.tag', 'No historical trial') : h('span.tag', `${prop.trial?.comparedCount ?? 0} past ${(prop.trial?.comparedCount ?? 0) === 1 ? 'slice' : 'slices'} tested`),
              h('span.tag', prop.readyToApply ? 'Ready to apply' : 'Needs backing'))),
          h('div.pb-tags',
            (prop.parts ?? []).map((pt) => h('span.tag', `${pt.label} · ${pt.joint ? 'product + engineering' : (pt.owners[0] || 'anyone')}`)),
            approvers.map((a) => h('span.tag.ink', `Backed by ${a.by} (${a.seat})`))),
          !canApprove && missing.length ? h('p.sx-quiet', [...new Set(missing.map((item) => item.reason))].join(' ')) : null,
          needsSecond
            ? h('div.pb-wait',
                h('span', h('b', 'Waiting for a second person. '), 'Distinct people must back both product and engineering.'),
                shareUrl
                  ? h('button.btn.sm', { type: 'button', onclick: async () => { await copyText(shareUrl); toast('Share link copied.', { quiet: true }); } }, 'Copy share link')
                  : h('small', 'Turn on Share in the top bar to invite a second person.'))
            : null,
          h('div.pb-prop-acts',
            canApprove
              ? h('button.btn.sm', {
                  type: 'button',
                  data: { k: `prop-approve-${prop.id}` },
                  disabled: busyAction === prop.id,
                  onclick: () => approveProposalAction(prop, 'approve'),
                }, `Approve as ${me.seat}`)
              : null,
            h('button.btn.sm.quiet', {
              type: 'button',
              data: { k: `prop-try-${prop.id}` },
              onclick: async () => {
                trialState = { loading: true, result: null, error: null, snapshotId: null };
                paintTrial();
                try {
                  const res = await api.playbook.preview(project.id, { proposalId: prop.id });
                  trialState = { loading: false, result: res, error: null, snapshotId: res.selectedId };
                } catch (err) {
                  trialState = { loading: false, result: null, error: err.message, snapshotId: null };
                }
                paintTrial();
              },
            }, 'Try on a past slice'),
            canApply
              ? h(`button.btn.sm.pri${busyAction === prop.id ? '.busy' : ''}`, {
                  type: 'button',
                  data: { k: `prop-apply-${prop.id}` },
                  disabled: busyAction === prop.id,
                  onclick: () => applyProposalAction(prop),
                }, 'Apply for next slice')
              : null));
      }));
  }

  function paintStudio() {
    const project = ctx.project();
    if (!project?.id) return;
    const ro = ctx.readOnly();
    const diffParts = changedPlaybookParts(project.settings, draft().now);
    // What holds the playbook back, each marked where it is shown.
    const blocks = ro ? [] : playbookProblems(pb()).map((p) => ({ key: p.field, text: p.text }));
    markBlocking(body, blocks.map((b) => b.key), (key) => key.startsWith('playbook.'));
    const waits = { ready: () => !blocks.length, missing: () => blocks.map((b) => ({ el: body.querySelector(`[data-block="${CSS.escape(b.key)}"]`), fixed: () => !playbookProblems(pb()).length })) };

    const savePlaybookDirect = async () => {
      try {
        const clean = { ...draft().now };
        delete clean.templateText;
        await api.writeProjectFile(project.id, 'playout.json', `${JSON.stringify(clean, null, 2)}\n`, {
          base: project.revision,
          requestId: newRequestId('pb-save'),
        });
        await actions.openProject(project.id, { quiet: true });
        toast('Playbook saved.', { quiet: true });
      } catch (error) {
        toast(error.message, { quiet: true, ms: 5000 });
      }
    };

    repaint(studioBar,
      blocks.length ? h('div.sx-blocks.pb-blocks', { attrs: { role: 'alert' } },
        h('b', blocks.length === 1 ? 'One thing to change before you can try or save the playbook' : `${blocks.length} things to change before you can try or save the playbook`),
        h('ul', blocks.map((b, i) => h('li', h('span', b.text),
          h('button.lk', { type: 'button', data: { k: `pb-go-${i}` }, onclick: () => showBlocking(body.querySelector(`[data-block="${CSS.escape(b.key)}"]`) ?? studioBar) }, 'Show me'))))) : null,
      h('div',
        h('b', 'Trial, approval, and portability'),
        h('p.sx-quiet', ro
          ? 'Run a read-only trial on past slices, export the playbook, or review open proposals in your seat.'
          : 'Try changes against past slices before saving, or compare and export portable bundles.')),
      h('div.pb-bar-acts',
        held(h('button.btn.sm', { type: 'button', data: { k: 'pb-try-past' }, onclick: () => runTrial() }, 'Try on a past slice'), waits),
        h('button.btn.sm', { type: 'button', data: { k: 'pb-compare' }, onclick: openCompareDialog }, 'Compare / Start from...'),
        h('a.btn.sm', { href: api.playbook.exportUrl(project.id), download: '', data: { k: 'pb-export' } }, 'Export playbook'),
        diffParts.parts.length || ro
          ? h('button.btn.sm.pri', { type: 'button', data: { k: 'pb-propose' }, onclick: proposeCurrentDraft }, 'Propose change')
          : null,
        !ro && diffParts.parts.length && !draft().dirty()
          ? held(h('button.btn.sm', { type: 'button', data: { k: 'pb-save-direct' }, onclick: savePlaybookDirect }, 'Save playbook'), waits)
          : null));

    paintTrial();
    paintProposals();

    // Visitor backer invite claim panel (grants custom role identity only, zero machine access)
    if (ro) {
      const codeIn = h('input.in', { placeholder: 'Paste backer invite code', attrs: { 'aria-label': 'Backer invite code' } });
      const claim = async () => {
        if (!codeIn.value.trim()) return codeIn.focus();
        try {
          const res = await api.playbook.claimInvite(project.id, { code: codeIn.value.trim() });
          codeIn.value = '';
          toast(`Bound to "${res.claimed.role}" backing role.`, { quiet: true });
          await refreshServer(true);
        } catch (error) {
          toast(error.message, { quiet: true });
        }
      };
      repaint(inviteHost, disclosure({
        key: 'pb-claim-invite',
        cls: 'pb-roles-box',
        summary: 'Claim a backer role invite',
        body: h('div.pb-roles-in',
          h('small.sx-quiet', 'Binds your session to a custom backing role (such as design or qa). Confers no machine access.'),
          h('div.pb-add-row', codeIn, h('button.btn.sm', { type: 'button', data: { k: 'pb-claim-go' }, onclick: claim }, 'Claim role'))),
      }));
    } else {
      repaint(inviteHost, null);
    }
  }

  const choose = (id) => set('template', id);

  function paintTemplates() {
    const current = pb().template ?? 'gwt';
    repaint(templates, templateCards(ctx, current, choose, paintTemplates));
    repaint(missing, missingTemplate(ctx, current, (id) => {
      choose(id);
      templates.querySelector(`[data-k="${CSS.escape(`tpl-${id}`)}"]`)?.focus({ preventScroll: true });
    }));
  }

  function sync() {
    const p = pb();
    const dis = ctx.readOnly();
    paintPlain();
    paintSteps();
    paintSkips();
    repaint(facts, chips('fact', FACT_KINDS.map((f) => ({ id: f.id, name: f.name, title: f.what, on: f.locked || (p.facts ?? []).includes(f.id), locked: f.locked })),
      (id, on) => set('facts', FACT_KINDS.map((f) => f.id).filter((x) => (x === id ? on : (pb().facts ?? []).includes(x))))));
    paintChecklists();
    paintSlots();
    paintBudget();
    repaint(states, chips('state', REQUIRED_STATES.map((s) => ({ id: s.id, name: s.name, title: s.what, on: (p.required_states ?? []).includes(s.id) })),
      (id, on) => set('required_states', REQUIRED_STATES.map((s) => s.id).filter((x) => (x === id ? on : (pb().required_states ?? []).includes(x))))));
    repaint(signoff, SIGNOFF.map((s) => {
      const on = (p.signoff ?? []).includes(s.id);
      return h(`button.pb-flag${on ? '.on' : ''}`, { type: 'button', data: { k: `sign-${s.id}` }, attrs: { 'aria-pressed': String(on) }, onclick: () => set('signoff', SIGNOFF.map((f) => f.id).filter((x) => (x === s.id ? !on : (pb().signoff ?? []).includes(x)))) },
        h('i.box'), h('b', s.name), h('span', s.what));
    }));
    paintTemplates();
    reflect(wordSlice, p.words?.slice ?? '');
    reflect(wordOrder, p.words?.['work order'] ?? '');
    wordSlice.readOnly = wordOrder.readOnly = dis;
    wordSample.textContent = `Reads as: "${(p.words?.slice || 'slice').replace(/^./, (c) => c.toUpperCase())} 1 of 2", "Build this one ${p.words?.['work order'] || 'work order'}".`;
    repaint(accept, toggle('accept', 'Engineer accepts a hand-off', p.acceptance !== false, (v) => set('acceptance', v)));
    repaint(inflight, stepper('flight', 'Work orders in flight', p.inflight ?? 2, { min: 1, max: 9, disabled: dis }, (n) => set('inflight', Math.round(n))));
    paintBackers();
    paintOutputs();
    paintNotes();
    const list = p.stop ?? [];
    repaint(stop, list.length
      ? h('ul.pb-stops', list.map((text, i) => h('li', h('span', text), dis ? null : h('button.pb-x', { type: 'button', data: { k: `stop-${i}` }, attrs: { 'aria-label': `Remove: ${text}` }, onclick: () => set('stop', list.filter((_, k) => k !== i)) }, icon('x')))))
      : h('span.sx-quiet', 'Only the built-in reasons so far.'));
    stopRow.hidden = dis;
    paintStudio();
    refreshServer();
  }

  return { id: 'playbook', el, body, sync, footer: () => note('Research and Decide cannot be switched off: the eight guarantees depend on them.') };
}
