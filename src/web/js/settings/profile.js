// Settings -> Project profile and Accept slice assumption resolution dialog.
// Follows AGENT-HELP.md: Pattern A for scan/import, crafted 5-field dialog for interview,
// Pattern B inline correction under one entry, Pattern C inline diff/impact review.
// Zero native <details> or <select> elements; uses disclosure() and picker() from controls.js.

import { holds } from '../../../core/seats.js';
import { sliceNumber } from '/core/record.js';
import {
  INTERVIEW_QUESTIONS,
  formatEvidence,
  profileFootingLine,
  profileSectionForAssumption,
  routeLabel,
} from '/core/profile.js';
import { api, jobId, newRequestId, registerApi } from '../api.js';
import { disclosure, picker } from '../controls.js';
import { getState, registerDeriveSelector } from '../state.js';
import { clock, dialog, enter, footingTag, h, icon, plural, spinner, toast } from '../ui.js';
import { copyText, note, repaint, sectionBox, segmented, toggle } from './parts.js';
import { held } from './blocking.js';
import { storedFolders } from '/core/folders.js';

const MAX_IMPORT_BYTES = 512 * 1024;

const INTERVAL_OPTIONS = [
  { id: String(5 * 60 * 1000), name: 'Every 5 minutes' },
  { id: String(15 * 60 * 1000), name: 'Every 15 minutes' },
  { id: String(60 * 60 * 1000), name: 'Every hour' },
  { id: String(6 * 60 * 60 * 1000), name: 'Every 6 hours' },
];

const AGE_OPTIONS = [
  { id: '7', name: '7 days' },
  { id: '14', name: '14 days' },
  { id: '30', name: '30 days' },
  { id: '60', name: '60 days' },
  { id: '90', name: '90 days' },
];

const SCAN_STEPS = [
  { id: 'manifests', name: 'Reading manifests and rules', match: /manifests/i },
  { id: 'rules', name: 'Reading agent rules and accepted records', match: /agent rules|accepted records/i },
  { id: 'tokens', name: 'Reading design tokens and component previews', match: /tokens|previews/i },
  { id: 'usage', name: 'Counting component usage across screens', match: /usage|Finished/i },
];

/** Registers `api.profile` methods on the shared web API client. */
export function registerProfileApi() {
  return registerApi('profile', ({ get, post, enc, P }) => ({
    read: (p, rev) => get(`${P(p)}/profile${rev ? `?rev=${enc(rev)}` : ''}`),
    downloadUrl: (p, format = 'envelope', rev) => `${P(p)}/profile/download?format=${enc(format)}${rev ? `&rev=${enc(rev)}` : ''}`,
    propose: (p, body) => post(`${P(p)}/profile/proposals`, body),
    apply: (p, id, body) => post(`${P(p)}/profile/proposals/${enc(id)}/apply`, body),
    dismiss: (p, id) => post(`${P(p)}/profile/proposals/${enc(id)}/dismiss`, {}),
    freshness: (p, body) => post(`${P(p)}/profile/freshness`, body),
    adopt: (p, body) => post(`${P(p)}/profile/adopt`, body),
    exportLocal: (p, body) => post(`${P(p)}/profile/export`, body),
  }));
}

/** Registers `view.profile` derived selector on the browser store. */
export function registerProfileSelectors() {
  registerDeriveSelector('profile', (record, _settings, base) => ({
    ref: base.profileRef ?? null,
    pendingCorrection: record?.profilePendingCorrection?.status === 'pending' ? record.profilePendingCorrection : null,
    resolutions: record?.assumptionResolutions ?? null,
  }));
}

const canOwnerEngineering = (me) => Boolean(me && me.owner !== false && holds(me.seat, ['engineering', 'lead']));
const COMPONENT_SOURCE = { sdk: 'From the platform', 'design-system': 'From the design system', custom: 'Custom' };
const isOwner = (me) => Boolean(me && me.owner !== false);

// ---------- Pattern A: Connected repository scan dialog ----------

function openScanDialog(ctx, { onDone }) {
  const projectId = ctx.project().id;
  let phase = 'ask'; // ask | building | done | failed
  let job = null;
  let error = '';
  let result = null;
  let timer = null;
  let ticker = null;
  let closed = false;
  let dlgApi = null;

  const view = h('div.kc');
  const foot = h('div.dlg-f.kc-f');

  function stepStates() {
    const seen = (job?.events ?? []).filter((e) => e.type === 'status').map((e) => e.text ?? '');
    const at = Math.max(0, ...SCAN_STEPS.map((s, i) => (seen.some((t) => s.match.test(t)) ? i : -1)));
    return SCAN_STEPS.map((s, i) => ({
      ...s,
      state: phase === 'done' ? 'done' : i < at ? 'done' : i === at ? 'now' : 'next',
    }));
  }

  function paint() {
    if (phase === 'ask') {
      repaint(view,
        h('div.pr-dlg-fields',
          h('p.pr-footing', 'Playout reads manifests, lock files, agent rules, accepted records, design tokens, and component usage counts in read-only mode. No code is modified or executed.'),
          h('div.pr-notice', h('div', h('b', 'Local read-only scan'), h('span', 'Produces a staged diff for engineering review before publishing.'))),
          error ? h('p.pr-err', { attrs: { role: 'alert' } }, error) : null));
      repaint(foot,
        h('button.btn', { type: 'button', data: { k: 'ps-cancel' }, onclick: () => dlgApi?.close(null) }, 'Cancel'),
        h('button.btn.pri', { type: 'button', data: { k: 'ps-start' }, onclick: start }, 'Read repository'));
    } else if (phase === 'building') {
      const started = job?.started ? Date.parse(job.started) : Date.now();
      const liveText = job?.events?.findLast((e) => e.type === 'status')?.text ?? 'Starting repository scan';
      repaint(view, h('div.kc-run',
        h('ol.kc-steps', stepStates().map((s) => h(`li.${s.state}`, h('i', s.state === 'done' ? icon('ok') : null), h('span', s.name)))),
        h('div.kc-live', spinner(), h('span', liveText), h('b.kc-clock.mono', clock(Date.now() - started))),
        h('small', 'You can close this dialog. The scan keeps running in the background.')));
      repaint(foot,
        h('button.btn', { type: 'button', data: { k: 'ps-stop' }, onclick: stop }, icon('stop'), 'Stop'),
        h('button.btn', { type: 'button', data: { k: 'ps-close-run' }, onclick: () => dlgApi?.close(null) }, 'Close'));
    } else if (phase === 'done') {
      const proposal = result?.proposal;
      const diff = proposal?.diff;
      const changes = (diff?.added?.length ?? 0) + (diff?.changed?.length ?? 0) + (diff?.removed?.length ?? 0);
      repaint(view, h('div.kc-done',
        h('div.kc-badge', icon('doc')),
        h('h3', 'Repository scan ready to review'),
        h('p', changes
          ? `${plural(changes, 'entry', 'entries')} changed or added across the profile. Review the changes before publishing.`
          : 'The scan matches the current profile revision.'),
        h('small.mono', proposal?.candidate?.digest ?? '')));
      repaint(foot,
        h('button.btn', { type: 'button', data: { k: 'ps-close-done' }, onclick: () => dlgApi?.close(null) }, 'Close'),
        h('button.btn.pri', { type: 'button', data: { k: 'ps-review' }, onclick: () => { dlgApi?.close(null); onDone?.(proposal); } }, 'Review the profile'));
    } else {
      repaint(view, h('div.kc-fail', { attrs: { role: 'alert' } },
        h('p', h('b', 'Scan did not finish. '), error || 'The scan stopped before completing.'),
        h('small', 'You can try again or import an engineer scan JSON instead.')));
      repaint(foot,
        h('button.btn', { type: 'button', data: { k: 'ps-close-fail' }, onclick: () => dlgApi?.close(null) }, 'Close'),
        h('button.btn.pri', { type: 'button', data: { k: 'ps-retry' }, onclick: () => { phase = 'ask'; error = ''; paint(); } }, 'Try again'));
    }
  }

  async function start() {
    error = '';
    try {
      const reply = await api.profile.propose(projectId, { kind: 'scan' });
      const id = jobId(reply);
      job = { id, state: 'running', started: new Date().toISOString(), events: [] };
      phase = 'building';
      ticker = setInterval(() => {
        if (!closed && phase === 'building') {
          const el = view.querySelector('.kc-clock');
          if (el) el.textContent = clock(Date.now() - Date.parse(job.started));
        }
      }, 1000);
      paint();
      poll();
    } catch (problem) {
      error = problem.message;
      paint();
    }
  }

  async function poll() {
    if (!job?.id) return;
    try {
      const data = await api.job(job.id);
      job = { ...job, ...data };
      if (data.state === 'running') {
        timer = setTimeout(poll, 350);
        if (!closed) paint();
        return;
      }
      clearInterval(ticker);
      if (data.state === 'done') {
        result = data.result;
        phase = 'done';
        if (closed) {
          toast('Profile scan is ready to review.');
          onDone?.(result?.proposal);
        }
      } else {
        error = data.state === 'stopped' ? 'The scan was stopped.' : (data.error || 'Scan failed.');
        phase = 'failed';
      }
    } catch (problem) {
      clearInterval(ticker);
      error = problem.message;
      phase = 'failed';
    }
    if (!closed) paint();
  }

  async function stop() {
    try { await api.stopJob(job.id); } catch (problem) { error = problem.message; }
  }

  paint();
  dialog({
    title: 'Read connected repository',
    sub: 'Collect stack, design system, conventions, and component usage from local files.',
    wide: true,
    body: (dlg) => {
      dlgApi = dlg;
      requestAnimationFrame(() => view.closest('.dlg')?.append(foot));
      return view;
    },
  }).then(() => {
    closed = true;
    clearTimeout(timer);
    clearInterval(ticker);
  });
}

// ---------- Pattern A: Import engineer's scan dialog ----------

function openImportDialog(ctx, { onDone }) {
  const projectId = ctx.project().id;
  let sourceTab = 'file';
  let fileName = '';
  let rawText = '';
  let error = '';
  let busy = false;
  let dlgApi = null;

  const view = h('div.pr-dlg-fields');
  const foot = h('div.dlg-f.kc-f');
  const fileInput = h('input.kc-file', { type: 'file', accept: '.json,application/json', tabindex: '-1', attrs: { 'aria-hidden': 'true' } });
  const pasteArea = h('textarea.ta.mono', {
    rows: 8,
    data: { k: 'pi-paste' },
    attrs: { 'aria-label': 'Portable scan JSON', placeholder: 'Paste the JSON written by: playout profile scan <project> --out profile.json' },
  });
  pasteArea.addEventListener('input', () => { rawText = pasteArea.value; paintFoot(); });

  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    error = '';
    if (f.size > MAX_IMPORT_BYTES) {
      error = 'Choose a profile JSON file up to 512 KB.';
      fileName = '';
      rawText = '';
    } else {
      try {
        fileName = f.name;
        rawText = await f.text();
      } catch {
        error = 'That file could not be read.';
      }
    }
    paint();
  });

  function paintFoot() {
    repaint(foot,
      h('button.btn', { type: 'button', data: { k: 'pi-cancel' }, onclick: () => dlgApi?.close(null) }, 'Cancel'),
      Object.assign(held(h(`button.btn.pri${busy ? '.busy' : ''}`, { type: 'button', data: { k: 'pi-submit' }, onclick: submit },
        busy ? 'Validating' : 'Preview scan diff'), {
        ready: () => Boolean(rawText.trim()),
        missing: () => [{ el: view.querySelector('[data-k="pi-drop"], [data-k="pi-paste"]'), fixed: () => Boolean(rawText.trim()) }],
      }), { disabled: busy }));
  }

  function paint() {
    const bodyControl = sourceTab === 'file'
      ? [
        h(`button.kc-drop${fileName ? '.has' : ''}`, { type: 'button', data: { k: 'pi-drop' }, onclick: () => fileInput.click() },
          icon(fileName ? 'doc' : 'plus'),
          fileName
            ? h('span', h('b', fileName), h('small', `${Math.max(1, Math.round(rawText.length / 1024))} KB · Choose another file`))
            : h('span', h('b', 'Choose profile.json'), h('small', 'Portable JSON from playout profile scan, up to 512 KB'))),
        fileInput,
      ]
      : [pasteArea];
    repaint(view,
      h('p.pr-footing', 'Import a portable scan JSON prepared by engineering. Source code stays on the engineer machine; read lines keep their file, commit SHA, and date under "Engineer\'s scan".'),
      segmented('pi-tab', 'Import source', [
        { id: 'file', name: 'Choose file' },
        { id: 'paste', name: 'Paste JSON' },
      ], sourceTab, (id) => { sourceTab = id; paint(); }),
      ...bodyControl,
      error ? h('p.pr-err', { attrs: { role: 'alert' } }, error) : null);
    paintFoot();
  }

  async function submit() {
    error = '';
    let envelope;
    try {
      envelope = JSON.parse(rawText);
    } catch {
      error = 'That text is not valid JSON.';
      paint();
      return;
    }
    busy = true;
    paint();
    try {
      const { proposal } = await api.profile.propose(projectId, { kind: 'import', envelope });
      dlgApi?.close(proposal);
      toast('Imported scan ready to review.');
      onDone?.(proposal);
    } catch (problem) {
      error = problem.message;
      busy = false;
      paint();
    }
  }

  paint();
  dialog({
    title: "Import engineer's scan",
    sub: 'Validate a portable profile JSON and preview its diff before publishing.',
    wide: true,
    body: (dlg) => {
      dlgApi = dlg;
      requestAnimationFrame(() => view.closest('.dlg')?.append(foot));
      return view;
    },
  });
}

// ---------- Crafted 5-question interview dialog (owner and joined visitor) ----------

function openInterviewDialog(ctx, { draft, onDone }) {
  const projectId = ctx.project().id;
  const answers = {
    platforms: draft?.answers?.platforms ?? '',
    framework: draft?.answers?.framework ?? '',
    minOS: draft?.answers?.minOS ?? '',
    designSystem: draft?.answers?.designSystem ?? '',
    fixed: draft?.answers?.fixed ?? '',
  };
  let busy = false;
  let error = '';
  let savedNote = '';
  let dlgApi = null;

  const view = h('div.pr-dlg-fields');
  const foot = h('div.dlg-f.kc-f');

  const inputs = INTERVIEW_QUESTIONS.map((q) => {
    const el = q.id === 'fixed'
      ? h('textarea.ta', { rows: 3, value: answers[q.id], data: { k: `iq-${q.id}` }, attrs: { placeholder: q.placeholder, 'aria-label': q.label } })
      : h('input.in', { value: answers[q.id], data: { k: `iq-${q.id}` }, attrs: { placeholder: q.placeholder, 'aria-label': q.label } });
    el.addEventListener('input', () => { answers[q.id] = el.value; savedNote = ''; });
    return { q, el };
  });

  function paint() {
    const me = ctx.me();
    const visitor = me?.owner === false;
    repaint(view,
      h('p.pr-footing', visitor
        ? 'Your replies are saved as a suggestion for engineering to review and publish.'
        : 'Answer what you know, or leave any field blank or "Unknown" to start from kit defaults. Partial replies can be saved at any time.'),
      ...inputs.map(({ q, el }) => h('label.pr-dlg-field',
        h('b', q.label),
        el,
        h('small', q.hint))),
      savedNote ? h('p.pr-row-meta', { attrs: { role: 'status' } }, savedNote) : null,
      error ? h('p.pr-err', { attrs: { role: 'alert' } }, error) : null);

    repaint(foot,
      h('button.btn', { type: 'button', data: { k: 'iq-cancel' }, onclick: () => dlgApi?.close(null) }, 'Close'),
      h('button.btn', { type: 'button', data: { k: 'iq-save-draft' }, disabled: busy, onclick: saveDraft }, 'Save draft'),
      h(`button.btn.pri${busy ? '.busy' : ''}`, { type: 'button', data: { k: 'iq-submit' }, disabled: busy, onclick: submit },
        busy ? 'Preparing review' : 'Review answers'));
  }

  async function saveDraft() {
    busy = true;
    error = '';
    paint();
    try {
      await api.profile.propose(projectId, { kind: 'interview', answers, draftOnly: true });
      savedNote = 'Partial replies saved.';
      busy = false;
      paint();
    } catch (problem) {
      error = problem.message;
      busy = false;
      paint();
    }
  }

  async function submit() {
    busy = true;
    error = '';
    paint();
    try {
      const { proposal } = await api.profile.propose(projectId, { kind: 'interview', answers });
      dlgApi?.close(proposal);
      toast('Interview answers ready for review.');
      onDone?.(proposal);
    } catch (problem) {
      error = problem.message;
      busy = false;
      paint();
    }
  }

  paint();
  dialog({
    title: 'Answer five questions',
    sub: 'Stated answers appear beside kit-derived assumptions before publishing.',
    wide: true,
    body: (dlg) => {
      dlgApi = dlg;
      requestAnimationFrame(() => view.closest('.dlg')?.append(foot));
      return view;
    },
  });
}

// ---------- Accept slice dialog (the agent's guesses; the person marks the wrong ones) ----------

const GUESS_KINDS = {
  note: 'Note', fact: 'About the app', stack: 'Tech stack', navigation: 'Navigation', component: 'Component',
  convention: 'Team habit', screen: 'Existing screen', support: 'What it supports', fixed: 'Fixed rule', settled: 'Already settled',
};

/** A guess in the order a person reads it: what they recognize first, how it is built underneath. */
function guessWords({ kind, text }) {
  // "Button with a Label for: Add habit, Cancel"
  const [how, parts] = text.split(' for: ');
  if (parts) return { title: parts, detail: `Built with ${how}` };
  return { title: text.replace(/^Navigation: /, ''), detail: GUESS_KINDS[kind] ?? kind };
}

/**
 * Opens the Accept slice dialog listing every guess the slice rests on. A row is marked only when it is wrong;
 * accepting records the rest as right under the person's name.
 * Owner engineering writes profile corrections and acceptance in one atomic transaction.
 * A joined visitor in engineering submits profile corrections as a proposal and shows
 * "Waiting for profile correction" on the hand-off.
 */
export function acceptSliceDialog(ctx, { view, profile, onDone } = {}) {
  const state = getState();
  const projectId = state.project?.id ?? ctx.project?.()?.id;
  const featureId = state.feature?.id;
  const me = state.me ?? ctx.me?.();
  const list = view?.assumptions ?? [];
  const baseFp = state.feature?.revision;
  const profileBaseDigest = profile === undefined ? view?.profileRef?.digest : profile?.digest ?? null;

  const choices = new Map(list.map((a) => [`${a.kind}:${a.id}`, {
    kind: a.kind,
    id: a.id,
    ...guessWords(a),
    wrong: false,
    value: '',
    changesProductBehavior: false,
  }]));
  const guesses = (n) => `${n} ${n === 1 ? 'guess' : 'guesses'}`;

  let busy = false;
  let error = '';
  let dlgApi = null;
  let requestId = newRequestId('accept');

  const box = h('div.pr-dlg-fields');
  const foot = h('div.dlg-f.kc-f');

  function paint() {
    const corrections = [...choices.values()].filter((c) => c.wrong);
    const wrong = corrections.length;
    const anyBehavior = corrections.some((c) => c.changesProductBehavior);
    const needsApproval = me?.owner === false && corrections.some((c) => profileSectionForAssumption(c.kind));

    repaint(box,
      h('p.pr-footing', `Accepting as ${me?.name ?? 'Engineer'} (${me?.seat ?? 'engineering'}). ${list.length ? `${guesses(list.length)} in this slice.` : 'No guesses in this slice.'}`),
      list.length ? h('div.pr-accept-list', [...choices.entries()].map(([key, item]) => {
        const valInput = h('input.in', {
          value: item.value,
          data: { k: `ac-val-${key}` },
          attrs: { placeholder: 'Enter the right information', 'aria-label': `Enter the right information for ${item.title}` },
          oninput: (e) => { item.value = e.target.value; },
        });
        const behaviorToggle = h('label.pr-accept-check',
          h('input', {
            type: 'checkbox',
            checked: item.changesProductBehavior,
            data: { k: `ac-beh-${key}` },
            onchange: (e) => { item.changesProductBehavior = e.target.checked; paint(); },
          }),
          h('span', 'This changes what the product does'));
        return h(`div.pr-accept-row${item.wrong ? '.corrected' : ''}`,
          h('div.pr-accept-top',
            h('div', h('b', item.title), h('div.pr-row-meta', item.detail)),
            h('button.btn.sm', {
              type: 'button',
              data: { k: `ac-wrong-${key}` },
              attrs: { 'aria-expanded': String(item.wrong), 'aria-label': `${item.wrong ? 'Keep this guess' : 'Fix this guess'}: ${item.title}` },
              onclick: () => { item.wrong = !item.wrong; error = ''; paint(); },
            }, item.wrong ? 'Keep this guess' : 'Fix this guess')),
          item.wrong ? [valInput, behaviorToggle] : null);
      })) : null,
      needsApproval
        ? h('div.pr-notice', h('div', h('b', 'Waiting for profile correction'), h('span', 'You joined by link, so the project owner approves your fix before work starts.')))
        : null,
      anyBehavior
        ? h('div.pr-notice', h('div', h('b', 'Goes back to product'), h('span', needsApproval
          ? 'After approval, product reviews the correction.'
          : 'A fix changes what the product does, so the slice returns before any work starts.')))
        : null,
      error ? h('p.pr-err', { attrs: { role: 'alert' } }, error) : null);

    repaint(foot,
      list.length ? h('span.pr-accept-left.pr-row-meta', wrong
        ? `${list.length - wrong} will be recorded as right, ${wrong} as wrong`
        : `${guesses(list.length)} will be recorded as right`) : null,
      h('button.btn', { type: 'button', data: { k: 'ac-cancel' }, onclick: () => dlgApi?.close(null) }, 'Not yet'),
      h(`button.btn.pri${busy ? '.busy' : ''}`, { type: 'button', data: { k: 'ac-submit' }, disabled: busy, onclick: submit },
        busy ? 'Saving' : needsApproval ? 'Send for approval' : anyBehavior ? 'Send slice back' : 'Accept slice'));
  }

  async function submit() {
    error = '';
    const items = [...choices.values()].map((c) => ({
      kind: c.kind,
      id: c.id,
      action: c.wrong ? 'correct' : 'confirm',
      ...(c.wrong ? { value: c.value.trim(), changesProductBehavior: c.changesProductBehavior } : {}),
    }));
    const missingVal = items.find((i) => i.action === 'correct' && !i.value);
    if (missingVal) {
      error = `Enter the right information for "${choices.get(`${missingVal.kind}:${missingVal.id}`).title}" or choose Keep this guess.`;
      paint();
      return;
    }
    busy = true;
    paint();
    try {
      const reply = await api.op(projectId, featureId, 'accept', [{
        items,
        ...(profileBaseDigest !== undefined ? { profileBaseDigest } : {}),
      }], { base: baseFp, requestId });
      dlgApi?.close(reply);
      if (reply.waitingForProfileCorrection) {
        toast('Waiting for profile correction. Submitted for owner engineering.');
      } else if (reply.returnedForRevision) {
        toast('Correction recorded. Slice returned for revision.');
      } else {
        toast('Accepted. Work orders can start.');
      }
      onDone?.(reply);
    } catch (problem) {
      error = problem.message;
      busy = false;
      // Rotate requestId on 409 conflict so a re-reviewed submission gets a fresh id.
      if (problem.status === 409) requestId = newRequestId('accept');
      paint();
    }
  }

  paint();
  return dialog({
    title: `Accept slice ${view?.record ? sliceNumber(view.record) : 1}`,
    sub: list.length
      ? 'The agent guessed these while writing the spec. Fix any that are wrong. Accepting says the rest are right, under your name.'
      : 'Accept this slice to release its work orders.',
    wide: true,
    body: (dlg) => {
      dlgApi = dlg;
      requestAnimationFrame(() => box.closest('.dlg')?.append(foot));
      return box;
    },
  });
}

// ---------- Export to more than one code folder (PL-030) ----------

const EXPORT_FILES = (digest) => [
  `.playout/profile/revisions/${digest}/PROFILE.md`,
  `.playout/profile/revisions/${digest}/catalog.json`,
  '.playout/profile/current.json',
  '.playout/profile/AGENTS-interface.md',
];

/** Lists the code folders, the primary one ticked; after the export, lists every file written in each. */
function openExportDialog(ctx, { data, rev, onDone }) {
  const projectId = ctx.project().id;
  const profile = data.selected?.profile ?? data.current?.profile;
  const ticked = new Set(data.exportFolders.filter((f) => f.primary).map((f) => f.label));
  const files = EXPORT_FILES(profile?.digest ?? '');
  const pathOf = (label) => data.exportFolders.find((f) => f.label === label)?.path;
  const folderHead = (label, extra) => h('div', h('b', label), extra, pathOf(label) ? h('div.pr-row-meta', pathOf(label)) : null);
  const list = h('div.pr-accept-list');
  const paint = () => repaint(list, data.exportFolders.map((f) => h('div.pr-accept-row',
    h('label.pr-accept-check',
      h('input', {
        type: 'checkbox',
        checked: ticked.has(f.label),
        data: { k: `pe-folder-${f.label}` },
        onchange: (e) => { if (e.target.checked) ticked.add(f.label); else ticked.delete(f.label); },
      }),
      folderHead(f.label, f.primary ? h('span', ' Primary code folder') : null)),
    h('pre.pr-pre', files.join('\n')))));
  const written = (destinations) => h('div.pr-dlg-fields', destinations.map((d) => h('div.pr-dlg-field', { data: { k: `pe-written-${d.label}` } },
    folderHead(d.label),
    h('pre.pr-pre', d.written.join('\n')))));
  paint();
  return dialog({
    title: 'Export to code folders',
    sub: `Revision ${String(profile?.digest ?? '').slice(0, 12)}. Each ticked folder gets its own copy in .playout/profile/.`,
    wide: true,
    body: list,
    actions: [
      { label: 'Cancel' },
      {
        label: 'Export profile',
        primary: true,
        on: async () => {
          const folders = data.exportFolders.filter((f) => ticked.has(f.label)).map((f) => ({ label: f.label, base: f.revision }));
          if (!folders.length) throw new Error('Tick at least one code folder.');
          try {
            return await api.profile.exportLocal(projectId, { mode: 'repo', rev, includeAgentsSection: true, folders });
          } catch (problem) {
            // Some folders were written before the error: the report names them.
            if (problem.body?.destinations?.length) return { failed: problem.message, destinations: problem.body.destinations };
            // A folder changed since this dialog opened: close it so a retry reads fresh revisions.
            if (problem.status === 409) return { stale: problem.message };
            throw problem;
          }
        },
      },
    ],
  }).then((res) => {
    if (!res) return;
    onDone?.();
    if (res.stale) return toast(res.stale, { quiet: true });
    const count = res.destinations.reduce((n, d) => n + d.written.length, 0);
    return dialog({
      title: res.failed ? 'Export stopped' : 'Profile exported',
      sub: res.failed ? res.failed : `${plural(count, 'file')} written in ${plural(res.destinations.length, 'code folder')}.`,
      body: res.failed
        ? h('div.pr-dlg-fields', h('p.pr-row-meta', `Written before the error: ${plural(count, 'file')} in ${plural(res.destinations.length, 'code folder')}.`), written(res.destinations))
        : written(res.destinations),
      actions: [{ label: 'Done', primary: true }],
    });
  });
}

// ---------- Settings -> Project profile section ----------

export function profileSection(ctx) {
  if (!api.profile) registerProfileApi();
  const { el, body } = sectionBox({
    id: 'profile',
    title: 'Project profile',
    file: '.playout/profile/',
    lead: 'One shared, versioned record of this app stack, design system, component catalog, and conventions.',
  });

  let loadedProjectId = null;
  let data = null;
  let loading = false;
  let loadError = null;
  let selectedRev = null;
  let filterText = '';
  let activeCorrectionKey = null; // `${section}:${id}` for inline Pattern B correction
  let applyReason = '';
  let applyingId = null;
  let busyAction = '';
  const openDisclosures = new Set();
  const corrections = new Map(); // `${section}:${id}` → { value, reason, saving, error }: typed, not yet sent

  const content = h('div.pr-root');
  body.append(content);
  // Where focus goes when a reload removed the control that was used (a published proposal's card).
  const heading = el.querySelector('h2');
  heading.tabIndex = -1;
  // The control in this view that last had focus. A busy button drawn disabled drops focus, so it is kept here.
  let lastUsed = null;
  content.addEventListener('focusin', (e) => { lastUsed = e.target.closest('[data-k]')?.dataset.k ?? ''; });
  let returnTo = null; // data-k that gets focus back once a reload has drawn it
  let correctionOpener = null; // data-k of the link that opened the correction box
  const focusLost = () => !document.activeElement || document.activeElement === document.body;

  // The one reload path. Every action that reloads the view comes here: focus goes back to the control that was
  // used, or the one the repaint put in its place, or this section's heading when it is gone (see returnFocus).
  async function refresh(rev = selectedRev) {
    const project = ctx.project();
    if (!project?.id) return;
    if (content.contains(document.activeElement) || focusLost()) returnTo = lastUsed;
    loadedProjectId = project.id;
    loading = true;
    loadError = null;
    paint();
    try {
      data = await api.profile.read(project.id, rev || undefined);
      selectedRev = rev;
    } catch (problem) {
      loadError = problem.message;
    } finally {
      loading = false;
      paint();
    }
  }

  function suggestChange(key, label, context, control = key) {
    const open = activeCorrectionKey === key;
    const action = open ? 'Hide change form' : label;
    return h('button.lk', {
      type: 'button',
      data: { k: `pr-corr-${control}` },
      attrs: { 'aria-expanded': String(open), 'aria-label': context ? `${action}: ${context}` : action },
      onclick: () => { activeCorrectionKey = open ? null : key; correctionOpener = `pr-corr-${control}`; paint(); },
    }, action);
  }

  function renderCorrectionBox(section, id, currentValue, fieldName, label) {
    // What the owner typed lives outside this drawing, so a repaint or reload of the view keeps it until it is
    // sent or cancelled. A box nobody typed in keeps nothing: it shows the entry's value as it is now.
    const key = `${section}:${id}`;
    const draft = corrections.get(key) ?? { value: currentValue === 'unknown' ? '' : String(currentValue ?? ''), reason: '', saving: false, error: '' };
    const keep = () => corrections.set(key, draft);
    const box = h('div.pr-corr');

    const draw = () => {
      const valInput = h('input.in', {
        value: draft.value,
        data: { k: `pc-val-${section}-${id}` },
        oninput: (e) => { draft.value = e.target.value; keep(); },
      });
      const reasonInput = h('input.in', {
        value: draft.reason,
        data: { k: `pc-why-${section}-${id}` },
        attrs: { placeholder: 'Why this changed or where it comes from' },
        oninput: (e) => { draft.reason = e.target.value; keep(); },
      });
      repaint(box,
        h('label', label, valInput),
        h('label', 'Reason', reasonInput),
        draft.error ? h('p.pr-err', { attrs: { role: 'alert' } }, draft.error) : null,
        h('div.pr-corr-acts',
          h(`button.btn.sm.pri${draft.saving ? '.busy' : ''}`, {
            type: 'button',
            disabled: draft.saving,
            data: { k: `pc-save-${section}-${id}` },
            onclick: async () => {
              if (!draft.value.trim() || !draft.reason.trim()) {
                draft.error = 'Enter the change and give a reason.';
                return draw();
              }
              draft.saving = true;
              draft.error = '';
              keep(); // a repaint while it sends draws the box busy, with what is being sent
              draw();
              try {
                await api.profile.propose(ctx.project().id, {
                  kind: 'correction',
                  baseDigest: data?.current?.profile?.digest ?? null,
                  section,
                  id,
                  patch: { [fieldName]: draft.value.trim() },
                  reason: draft.reason.trim(),
                });
                corrections.delete(key);
                if (activeCorrectionKey === key) activeCorrectionKey = null;
                lastUsed = correctionOpener; // the box goes away: focus returns to the link that opened it
                toast('Change sent for review.');
                await refresh(null);
              } catch (problem) {
                draft.error = problem.message;
                draft.saving = false;
                if (box.isConnected) draw(); else paint();
              }
            },
          }, 'Send change for review'),
          h('button.btn.sm', {
            type: 'button',
            data: { k: `pc-cancel-${section}-${id}` },
            onclick: () => { corrections.delete(key); activeCorrectionKey = null; paint(); },
          }, 'Cancel')));
    };
    draw();
    return box;
  }

  function renderProposalCard(proposal) {
    const me = ctx.me();
    const canApply = canOwnerEngineering(me);
    const stale = proposal.baseDigest !== (data?.current?.profile?.digest ?? null);
    const diff = proposal.diff ?? { added: [], changed: [], removed: [] };
    const allChanges = [
      ...diff.changed.map((c) => ({ ...c, kind: 'Changed' })),
      ...diff.added.map((c) => ({ ...c, kind: 'Added' })),
      ...diff.removed.map((c) => ({ ...c, kind: 'Removed' })),
    ];
    const impact = proposal.impact ?? [];
    const returnsSlice = proposal.correction?.changesProductBehavior
      || proposal.correction?.items?.some((item) => item.changesProductBehavior);
    const reasonInput = h('input.in', {
      value: applyReason || proposal.correction?.reason || proposal.candidate?.reason || '',
      data: { k: `pa-why-${proposal.id}` },
      attrs: { placeholder: 'Reason for publishing this revision', 'aria-label': 'Publish reason' },
      oninput: (e) => { applyReason = e.target.value; },
    });

    return h('div.pr-prop',
      h('div.pr-prop-h',
        h('div',
          h('b', `Review ${routeLabel(proposal.candidate?.route ?? proposal.kind)} proposal`),
          h('div.pr-row-meta', `Proposed by ${proposal.by} (${proposal.seat}) · ${plural(allChanges.length, 'change')}`)),
        h('span.pr-tag', proposal.kind)),
      returnsSlice ? note('Approval sends the slice back to product for review.') : null,
      allChanges.length
        ? h('div.pr-diff-list', allChanges.slice(0, 8).map((c) => h('div.pr-diff-item',
          h('div.pr-row-top', h('b', c.label), h('span.pr-tag.quiet', c.kind)),
          h('div.pr-diff-cols',
            h('div.pr-diff-box', h('small', 'Before'), c.before ?? 'Not set', c.beforeEvidence ? h('div.pr-row-meta', formatEvidence(c.beforeEvidence)) : null),
            h('div.pr-diff-box.after', h('small', 'After'), c.after ?? 'Removed', c.afterEvidence ? h('div.pr-row-meta', formatEvidence(c.afterEvidence)) : null)))))
        : h('p.pr-row-meta', 'No factual differences from the current revision.'),
      allChanges.length > 8
        ? disclosure({
          key: `pr-more-diff-${proposal.id}`,
          summary: `Show ${allChanges.length - 8} more changes`,
          open: openDisclosures.has(`pr-more-diff-${proposal.id}`),
          onToggle: (on) => (on ? openDisclosures.add(`pr-more-diff-${proposal.id}`) : openDisclosures.delete(`pr-more-diff-${proposal.id}`)),
          body: () => h('div.pr-diff-list', allChanges.slice(8).map((c) => h('div.pr-diff-item',
            h('div.pr-row-top', h('b', c.label), h('span.pr-tag.quiet', c.kind)),
            h('div.pr-row-meta', `${c.before ?? 'Not set'} changes to ${c.after ?? 'Removed'}`)))),
        })
        : null,
      impact.length ? h('div.pr-impact',
        h('b', `Affected specs (${impact.length})`),
        ...impact.map((feat) => h('div.pr-impact-row',
          h('div',
            h('b', feat.title),
            h('div.pr-row-meta', feat.status),
            h('div.pr-row-meta', feat.entries.map((e) => `${e.label}: ${e.before ?? 'none'} changes to ${e.after ?? 'removed'}`).join('; '))),
          h('button.btn.sm', {
            type: 'button',
            data: { k: `pr-impact-${feat.featureId}` },
            onclick: () => openImpactDialog(feat),
          }, 'Review impact')))) : null,
      canApply ? [
        stale ? note('The profile changed after this proposal. Dismiss it and submit a new proposal from the current profile.')
          : h('label.pr-dlg-field', h('b', 'Publish reason'), reasonInput),
        h('div.pr-bar',
          stale ? null : h(`button.btn.sm.pri${applyingId === proposal.id ? '.busy' : ''}`, {
            type: 'button',
            disabled: applyingId === proposal.id,
            data: { k: `pa-apply-${proposal.id}` },
            onclick: async () => {
              const reason = reasonInput.value.trim();
              if (!reason) { toast('Give a reason for publishing this revision.', { quiet: true }); return; }
              applyingId = proposal.id;
              paint();
              try {
                const result = await api.profile.apply(ctx.project().id, proposal.id, {
                  baseDigest: data?.current?.profile?.digest ?? null,
                  reason,
                  requestId: newRequestId('profile-apply'),
                });
                applyReason = '';
                toast(result.returnedForRevision ? 'Profile published. Slice sent back to product.' : 'Profile revision published.');
                await refresh(null);
              } catch (problem) {
                toast(problem.message, { quiet: problem.status === 409 });
                if (problem.status === 409) await refresh(null);
              } finally {
                applyingId = null;
                paint();
              }
            },
          }, applyingId === proposal.id ? 'Publishing' : 'Apply profile revision'),
          h('button.btn.sm', {
            type: 'button',
            data: { k: `pa-dismiss-${proposal.id}` },
            onclick: async () => {
              try {
                await api.profile.dismiss(ctx.project().id, proposal.id);
                toast('Proposal dismissed.', { quiet: true });
                await refresh(null);
              } catch (problem) {
                toast(problem.message, { quiet: true });
              }
            },
          }, 'Dismiss proposal')),
      ] : note(me?.owner === false
        ? 'Waiting for owner engineering to review and publish this proposal.'
        : 'Switch your seat to engineering or lead to publish this revision.', 'seat'));
  }

  function openImpactDialog(feat) {
    dialog({
      title: `Review impact: ${feat.title}`,
      sub: feat.status,
      wide: true,
      body: h('div.pr-dlg-fields',
        ...feat.entries.map((entry) => h('div.pr-diff-item',
          h('b', entry.label),
          h('div.pr-diff-cols',
            h('div.pr-diff-box', h('small', 'Before'), entry.before ?? 'Not set'),
            h('div.pr-diff-box.after', h('small', 'After'), entry.after ?? 'Removed')),
          h('div.pr-row-meta', `Source: ${entry.source}`))),
        feat.released
          ? note('This spec is already handed off or released. Its original profile evidence remains pinned and unchanged.', 'doc')
          : note('This draft can adopt the current profile revision.', 'doc')),
      actions: [
        { label: 'Close' },
        ...(feat.canAdopt ? [{
          label: 'Adopt current profile',
          primary: true,
          on: async () => {
            const detail = await api.feature(ctx.project().id, feat.featureId);
            await api.profile.adopt(ctx.project().id, {
              featureId: feat.featureId,
              base: detail.fingerprint,
              requestId: newRequestId('adopt'),
            });
            toast(`${feat.title} adopted the current profile.`);
            await refresh(null);
            return true;
          },
        }] : []),
      ],
    });
  }

  function renderEmptyState() {
    const me = ctx.me();
    const owner = isOwner(me);
    const hasRepo = Boolean(data?.hasRepo);
    const openProposals = (data?.proposals ?? []).filter((p) => p.status === 'open');
    return [
      h('div.pr-empty',
        h('div',
          h('h3', 'No project profile yet'),
          h('p', 'Gather the app stack, design system, component catalog, and conventions once. Every feature in this project reads from the same pinned revision.')),
        h('div.pr-routes',
          h(`button.pr-route-card${owner && !hasRepo ? '.held' : ''}`, {
            type: 'button',
            disabled: !owner,
            data: { k: 'pr-route-scan' },
            attrs: { 'aria-disabled': owner && !hasRepo ? 'true' : null },
            // Without a folder it waits on one: pressing it goes to the code folders in About.
            onclick: () => (hasRepo ? openScanDialog(ctx, { onDone: () => refresh(null) })
              : ctx.point('about', 'folders', () => storedFolders(ctx.drafts().settings.now).length > 0)),
          },
            h('b', 'Read connected repository'),
            h('small', !owner ? 'Owner only on the local machine.' : !hasRepo ? 'Attach a code folder in About first.' : 'Read manifests, rules, design tokens, and component usage counts.')),
          h('button.pr-route-card', {
            type: 'button',
            disabled: !owner,
            data: { k: 'pr-route-import' },
            onclick: () => openImportDialog(ctx, { onDone: () => refresh(null) }),
          },
            h('b', "Import engineer's scan"),
            h('small', !owner ? 'Owner only.' : 'Import a reviewed portable JSON from playout profile scan without needing local repo access.')),
          h('button.pr-route-card', {
            type: 'button',
            data: { k: 'pr-route-interview' },
            onclick: () => openInterviewDialog(ctx, { draft: data?.interviewDraft, onDone: () => refresh(null) }),
          },
            h('b', 'Answer five questions'),
            h('small', 'State platforms, UI framework, oldest OS, design system, and fixed rules. Defaults fill the rest.')))),
      ...openProposals.map(renderProposalCard),
    ];
  }

  function renderProfileView() {
    const me = ctx.me();
    const owner = isOwner(me);
    const canApply = canOwnerEngineering(me);
    const selected = data.selected ?? data.current;
    const profile = selected.profile;
    const isHistorical = Boolean(selectedRev && data.current && selectedRev !== data.current.profile.digest);
    const openProposals = (data.proposals ?? []).filter((p) => p.status === 'open');
    const freshness = data.freshness ?? {};
    const q = filterText.trim().toLowerCase();
    const filteredCatalog = (profile.catalog ?? []).filter((entry) => (
      !q || `${entry.name} ${entry.node} ${entry.built_with} ${entry.kind} ${entry.purpose}`.toLowerCase().includes(q)
    ));

    const filterInput = h('input.in', {
      type: 'search',
      value: filterText,
      data: { k: 'pr-cat-filter' },
      attrs: { 'aria-label': 'Filter component catalog', placeholder: 'Find a component' },
      oninput: (e) => { filterText = e.target.value; paint(); },
    });

    const parts = [
      // Summary header
      h('div.pr-head',
        h('div.pr-head-main',
          h('div.pr-head-title',
            h('b', profile.appName),
            h('span.pr-tag', routeLabel(profile.route)),
            isHistorical ? h('span.pr-tag.warn', 'Viewing past revision') : null),
          h('div.pr-footing', selected.footingLine || profileFootingLine(profile)),
          h('div.pr-head-meta', `${String(profile.date).slice(0, 10)} · by ${profile.author} · ${profile.reason}`)),
        h('div.pr-bar',
          isHistorical ? h('button.btn.sm', { type: 'button', data: { k: 'pr-back-current' }, onclick: () => refresh(null) }, 'Back to current') : null,
          owner && data.hasRepo ? h('button.btn.sm', { type: 'button', data: { k: 'pr-rescan' }, onclick: () => openScanDialog(ctx, { onDone: () => refresh(null) }) }, 'Read repository') : null,
          owner ? h('button.btn.sm', { type: 'button', data: { k: 'pr-import' }, onclick: () => openImportDialog(ctx, { onDone: () => refresh(null) }) }, "Import scan") : null,
          h('button.btn.sm', { type: 'button', data: { k: 'pr-interview' }, onclick: () => openInterviewDialog(ctx, { draft: data?.interviewDraft, onDone: () => refresh(null) }) }, 'Answer five questions'))),

      // Overdue handover / freshness alert
      freshness.notice ? h('div.pr-notice',
        h('div',
          h('b', freshness.newScanRequested ? 'New scan requested' : 'Repository files changed'),
          h('span', freshness.notice)),
        owner ? h('button.btn.sm.pri', {
          type: 'button',
          data: { k: 'pr-fresh-act' },
          onclick: () => (freshness.newScanRequested
            ? openImportDialog(ctx, { onDone: () => refresh(null) })
            : openScanDialog(ctx, { onDone: () => refresh(null) })),
        }, freshness.newScanRequested ? 'Import new scan' : 'Run fresh scan') : null) : null,

      // Pending proposals (Pattern C inline before/after review)
      ...openProposals.map(renderProposalCard),

      // Impact from the most recent published change
      data.impact?.length ? h('div.pr-impact',
        h('b', `Recent revision impact (${data.impact.length})`),
        ...data.impact.map((feat) => h('div.pr-impact-row',
          h('div', h('b', feat.title), h('div.pr-row-meta', feat.status)),
          h('button.btn.sm', { type: 'button', data: { k: `pr-cur-impact-${feat.featureId}` }, onclick: () => openImpactDialog(feat) }, 'Review impact')))) : null,

      // Four parts grid: Stack + Design system / Navigation + Conventions & risks
      h('div.pr-grid',
        h('div.pr-card',
          h('div.pr-card-h', h('h3', 'Stack'), h('span.pr-tag.quiet', plural(profile.stack.length, 'entry', 'entries'))),
          h('div.pr-rows', profile.stack.length ? profile.stack.map((s) => {
            const key = `stack:${s.id}`;
            return h('div.pr-row',
              h('div.pr-row-top',
                h('div.pr-row-title', h('b', s.key), footingTag(s.evidence?.kind ?? 'assumed')),
                !isHistorical ? suggestChange(key, 'Suggest a value', s.key) : null),
              h('div.pr-row-val', s.value),
              h('div.pr-row-meta', formatEvidence(s.evidence)),
              activeCorrectionKey === key ? renderCorrectionBox('stack', s.id, s.value, 'value', 'New value') : null);
          }) : h('p.pr-row-meta', 'No stack entries yet.'))),

        h('div.pr-card',
          h('div.pr-card-h', h('h3', 'Design system & navigation')),
          h('div.pr-rows',
            h('div.pr-row',
              h('div.pr-row-top',
                h('div.pr-row-title', h('b', 'Design system'), footingTag(profile.designSystem.evidence?.kind ?? 'assumed')),
                !isHistorical ? suggestChange('designSystem:main', 'Suggest a design system', null, 'ds') : null),
              h('div.pr-row-val', `${profile.designSystem.name} · Package: ${profile.designSystem.package}`),
              h('div.pr-row-meta', `Tokens: ${profile.designSystem.tokens} · Docs: ${profile.designSystem.docs}`),
              h('div.pr-row-meta', formatEvidence(profile.designSystem.evidence)),
              activeCorrectionKey === 'designSystem:main' ? renderCorrectionBox('designSystem', 'main', profile.designSystem.name, 'name', 'Design system name') : null),
            h('div.pr-row',
              h('div.pr-row-top',
                h('div.pr-row-title', h('b', 'Navigation'), footingTag(profile.navigation.evidence?.kind ?? 'assumed')),
                !isHistorical ? suggestChange('navigation:main', 'Suggest a navigation change', null, 'nav') : null),
              h('div.pr-row-val', profile.navigation.pattern),
              profile.navigation.places?.length ? h('div.pr-row-meta', `Places: ${profile.navigation.places.join(', ')}`) : null,
              h('div.pr-row-meta', formatEvidence(profile.navigation.evidence)),
              activeCorrectionKey === 'navigation:main' ? renderCorrectionBox('navigation', 'main', profile.navigation.pattern, 'pattern', 'Navigation pattern') : null)))),

      // Conventions and sign-off risk areas
      h('div.pr-card',
        h('div.pr-card-h', h('h3', 'Conventions and risk areas'), h('span.pr-tag.quiet', `${plural(profile.conventions.length, 'convention')} · ${plural(profile.riskAreas.length, 'sign-off area')}`)),
        h('div.pr-rows',
          ...(profile.conventions.length ? profile.conventions.map((c) => {
            const key = `conventions:${c.id}`;
            return h('div.pr-row',
              h('div.pr-row-top',
                h('div.pr-row-title', h('b', c.text), footingTag(c.evidence?.kind ?? 'assumed')),
                !isHistorical ? suggestChange(key, 'Suggest a rule change', c.text) : null),
              h('div.pr-row-meta', formatEvidence(c.evidence)),
              activeCorrectionKey === key ? renderCorrectionBox('conventions', c.id, c.text, 'text', 'New rule') : null);
          }) : [h('p.pr-row-meta', 'No conventions recorded yet.')]),
          ...(profile.riskAreas.map((r) => h('div.pr-row',
            h('div.pr-row-top', h('div.pr-row-title', h('b', `Sign-off: ${r.area}`), h('span.pr-tag.quiet', `owner: ${r.owner}`), footingTag(r.evidence?.kind ?? 'assumed'))),
            h('div.pr-row-meta', formatEvidence(r.evidence))))))),

      // Component catalog with Pattern B inline correction under each entry
      h('div.pr-card',
        h('div.pr-card-h',
          h('h3', 'Component catalog'),
          h('span.pr-tag.quiet', `${filteredCatalog.length} of ${profile.catalog.length} shown`)),
        h('div.pr-cat-bar', filterInput),
        filteredCatalog.length
          ? h('div.pr-cat-list', { attrs: { tabindex: '0', 'aria-label': 'Project component catalog' } }, filteredCatalog.map((entry) => {
            const key = `catalog:${entry.id}`;
            return h('div.pr-row',
              h('div.pr-row-top',
                h('div.pr-row-title',
                  h('b', entry.name),
                  COMPONENT_SOURCE[entry.kind] ? h('span.pr-tag.quiet', COMPONENT_SOURCE[entry.kind]) : null,
                  footingTag(entry.evidence?.kind ?? 'assumed')),
                !isHistorical ? suggestChange(key, 'Suggest what to build with', entry.name) : null),
              h('div.pr-row-val', entry.built_with),
              h('div.pr-cat-specs',
                h('span', h('b', 'Minimum OS: '), String(entry.osFloor)),
                h('span', h('b', 'Usage: '), String(entry.usageCount)),
                h('span', h('b', 'Owner: '), String(entry.owner)),
                h('span', h('b', 'Platform: '), String(entry.platform))),
              entry.limits ? h('div.pr-row-meta', entry.limits) : null,
              h('div.pr-row-meta', formatEvidence(entry.evidence)),
              activeCorrectionKey === key ? renderCorrectionBox('catalog', entry.id, entry.built_with, 'built_with', 'Component or API') : null);
          }))
          : h('p.sx-empty', 'No components match that filter.')),

      // Freshness controls (owner-only opt-in & handover age)
      disclosure({
        key: 'pr-freshness',
        summary: `Freshness and handover age${freshness.watchEnabled ? ' · Watching' : ''}`,
        open: openDisclosures.has('pr-freshness'),
        onToggle: (on) => (on ? openDisclosures.add('pr-freshness') : openDisclosures.delete('pr-freshness')),
        body: () => h('div.pr-dlg-fields',
          h('div.pr-fresh-grid',
            toggle('pr-watch', 'Watch manifests and design tokens', Boolean(freshness.watchEnabled), async (next) => {
              if (!owner) return;
              try {
                await api.profile.freshness(ctx.project().id, { watchEnabled: next });
                await refresh(selectedRev);
              } catch (problem) { toast(problem.message, { quiet: true }); }
            }),
            h('span', 'Check interval'),
            picker('pr-interval', 'Freshness check interval', INTERVAL_OPTIONS, String(freshness.intervalMs ?? 900000), async (val) => {
              if (!owner) return;
              try {
                await api.profile.freshness(ctx.project().id, { intervalMs: Number(val) });
                await refresh(selectedRev);
              } catch (problem) { toast(problem.message, { quiet: true }); }
            }, { disabled: !owner }),
            h('span', 'Handover max age'),
            picker('pr-age', 'Handover max age', AGE_OPTIONS, String(freshness.handoverMaxAgeDays ?? 30), async (val) => {
              if (!owner) return;
              try {
                await api.profile.freshness(ctx.project().id, { handoverMaxAgeDays: Number(val) });
                await refresh(selectedRev);
              } catch (problem) { toast(problem.message, { quiet: true }); }
            }, { disabled: !owner })),
          owner && data.hasRepo ? h('div.pr-bar',
            h(`button.btn.sm${busyAction === 'check' ? '.busy' : ''}`, {
              type: 'button',
              disabled: busyAction === 'check',
              data: { k: 'pr-check-now' },
              onclick: async () => {
                busyAction = 'check';
                paint();
                try {
                  const res = await api.profile.freshness(ctx.project().id, { checkNow: true });
                  toast(res.scan ? 'Changes found. Fresh scan queued.' : 'Manifests and tokens are unchanged.', { quiet: true });
                  await refresh(null);
                } catch (problem) { toast(problem.message, { quiet: true }); }
                finally { busyAction = ''; paint(); }
              },
            }, 'Check for changes now')) : null),
      }),

      // Builder access (MCP) and local exports
      disclosure({
        key: 'pr-builder-access',
        summary: 'Builder access (MCP) and local export',
        open: openDisclosures.has('pr-builder-access'),
        onToggle: (on) => (on ? openDisclosures.add('pr-builder-access') : openDisclosures.delete('pr-builder-access')),
        body: () => h('div.pr-dlg-fields',
          h('div.pr-dlg-field',
            h('b', 'Local MCP resource server'),
            h('pre.pr-pre', `${data.mcpCommand}\n${data.mcpUri}\n${data.mcpUri}/catalog`),
            h('div.pr-bar',
              h('button.btn.sm', { type: 'button', data: { k: 'pr-copy-mcp' }, onclick: async () => { await copyText(`${data.mcpCommand}\n${data.mcpUri}`); toast('MCP command copied.', { quiet: true }); } }, 'Copy MCP command'))),
          h('div.pr-dlg-field',
            h('b', "Engineer's portable scan command"),
            h('pre.pr-pre', data.scanCommand)),
          h('div.pr-bar',
            h('a.btn.sm', { href: api.profile.downloadUrl(ctx.project().id, 'envelope', selectedRev), download: '', data: { k: 'pr-dl-json' } }, 'Download portable JSON'),
            h('a.btn.sm', { href: api.profile.downloadUrl(ctx.project().id, 'agents', selectedRev), download: '', data: { k: 'pr-dl-agents' } }, 'Download AGENTS.md section'),
            owner ? h('button.btn.sm', {
              type: 'button',
              data: { k: 'pr-copy-agents' },
              onclick: async () => {
                try {
                  const res = await api.profile.exportLocal(ctx.project().id, { mode: 'agents', rev: selectedRev });
                  await copyText(res.markdown);
                  toast('AGENTS.md interface section copied.', { quiet: true });
                } catch (problem) { toast(problem.message, { quiet: true }); }
              },
            }, 'Copy AGENTS.md section') : null,
            owner && data.hasRepo ? h('button.btn.sm', {
              type: 'button',
              data: { k: 'pr-export-repo' },
              onclick: async () => {
                if (data.exportFolders?.length > 1) return openExportDialog(ctx, { data, rev: selectedRev, onDone: () => refresh(selectedRev) });
                try {
                  const res = await api.profile.exportLocal(ctx.project().id, { mode: 'repo', rev: selectedRev, includeAgentsSection: true, base: data.repoRevision });
                  toast(`Exported ${res.written.length} files into repository .playout/profile/.`);
                } catch (problem) { toast(problem.message, { quiet: true }); }
                // PL-082: read the folder's new pointer, as the dialog's onDone does, so the next export is not refused.
                finally { refresh(selectedRev); }
              },
            }, 'Export to repository') : null)),
      }),

      // Revision history with Undo (publishes new revision restoring prior value)
      data.revisions?.length ? disclosure({
        key: 'pr-revisions',
        summary: `Revision history (${data.revisions.length})`,
        open: openDisclosures.has('pr-revisions'),
        onToggle: (on) => (on ? openDisclosures.add('pr-revisions') : openDisclosures.delete('pr-revisions')),
        body: () => h('div.pr-rev-list', data.revisions.map((rev) => {
          const isCurrent = rev.digest === data.current?.profile?.digest;
          return h(`div.pr-rev-row${rev.digest === profile.digest ? '.on' : ''}`,
            h('div',
              h('b', `${routeLabel(rev.route)} · ${String(rev.date).slice(0, 10)}${isCurrent ? ' (current)' : ''}`),
              h('div.pr-row-meta', `${String(rev.date).slice(0, 10)} · ${rev.author} · ${rev.reason}`)),
            h('div.pr-bar',
              rev.digest !== profile.digest ? h('button.btn.sm', { type: 'button', data: { k: `pr-view-${rev.digest}` }, onclick: () => refresh(rev.digest) }, 'Inspect') : null,
              !isCurrent && canApply ? h('button.btn.sm', {
                type: 'button',
                data: { k: `pr-undo-${rev.digest}` },
                onclick: async () => {
                  try {
                    const { proposal } = await api.profile.propose(ctx.project().id, {
                      kind: 'undo',
                      targetDigest: rev.digest,
                      reason: 'Restore an earlier profile revision',
                    });
                    toast(`Restore proposal ${proposal.id} staged for review.`);
                    await refresh(null);
                  } catch (problem) { toast(problem.message, { quiet: true }); }
                },
              }, 'Restore') : null));
        })),
      }) : null,
    ];

    return parts;
  }

  function paint() {
    if (loading && !data) {
      return repaint(content, h('p.pr-row-meta', 'Loading project profile...'));
    }
    if (loadError) {
      repaint(content,
        h('div.pr-err', { attrs: { role: 'alert' } }, loadError),
        h('div.pr-bar', h('button.btn.sm', { type: 'button', data: { k: 'pr-retry' }, onclick: () => refresh(selectedRev) }, 'Retry')));
      return returnFocus();
    }
    if (!data) return;
    const nodes = data.current ? renderProfileView() : renderEmptyState();
    repaint(content, ...nodes);
    enter(content.firstElementChild, { y: 6 });
    returnFocus();
  }

  // After a reload: focus that moved on (into a dialog, or to another field) stays where it is. A control drawn
  // disabled while its action finishes gets focus on the next paint, which draws it enabled.
  function returnFocus() {
    if (returnTo === null || loading) return;
    if (!focusLost()) { returnTo = null; return; }
    const next = returnTo && content.querySelector(`[data-k="${CSS.escape(returnTo)}"]`);
    if (next?.disabled) return;
    returnTo = null;
    (next || heading).focus({ preventScroll: true });
  }

  function sync() {
    const project = ctx.project();
    if (!project?.id) return;
    if (loadedProjectId !== project.id && !loading) {
      selectedRev = null;
      activeCorrectionKey = null;
      corrections.clear();
      lastUsed = null;
      refresh(null);
    } else if (data) {
      paint();
    }
  }

  return {
    id: 'profile',
    el,
    body,
    sync,
    refresh,
    destroy: () => {},
  };
}
