import { holds } from '../../../core/seats.js';
import DV from '/kits/devices/devices.js';
import { renderSurfaceForm, surfaceBounds } from '/kits/surfaces/render.js';
import { KIT_STATES, kitLimits } from '/core/kit-checks.js';
import { activeKitTrials, kitDigests } from '/core/record.js';
import { kitMotion, renderKitSpecimen } from '/core/wire.js';
import { api, fileBase, jobId, newRequestId, registerApi } from '../api.js';
import { actions, getState, registerDeriveSelector } from '../state.js';
import { clock, dialog, enter, h, icon, modKey, plural, relTime, spinner, toast } from '../ui.js';
import { disclosure, picker } from '../controls.js';
import { agentPicker } from '../assist/agent.js';
import { pathWarning } from '../path-warn.js';
import { fileText } from './model.js';
import { repaint, segmented } from './parts.js';
import { kitThreads } from './kit-threads.js';
import { held, pointAt } from './blocking.js';

const KIND_OPTIONS = [
  { id: 'components', name: 'Components' },
  { id: 'devices', name: 'Devices' },
  { id: 'surfaces', name: 'Surfaces' },
  { id: 'presets', name: 'Rule presets' },
];
const KIND_NOUN = { components: 'component kit', devices: 'device kit', surfaces: 'surface kit', presets: 'rule preset' };
const stateName = { rest: 'Rest', focus: 'Focus', disabled: 'Disabled' };
const statusName = { 'built-in': 'Built-in', legacy: 'Legacy, review to replace', approved: 'Approved', unreviewed: 'Unreviewed' };
const button = (key, label, onclick, primary = false, disabled = false) => h(`button.btn.sm${primary ? '.pri' : ''}`, { type: 'button', data: { k: key }, onclick, disabled }, label);
const group = (...children) => h('div.kr-actions', children);
const cap = (text) => h('small.kr-cap', text);
const errorLine = (text) => (text ? h('p.kr-error', { attrs: { role: 'alert' } }, text) : null);

let registered = false;
/** Registers Wave 2 Kits API methods and state derive selector on the Wave 1 seams. */
export function registerKitsWeb() {
  if (registered) return;
  registered = true;
  if (!api.kitsByKind) {
    registerApi('kitsByKind', ({ get, post, enc, P }) => ({
      list: (p, kind) => get(`${P(p)}/kits/by-kind/${enc(kind)}`),
      revision: (p, kind, id, { retry = false, feature = null } = {}) => {
        const q = new URLSearchParams();
        if (retry) q.set('retry', '1');
        if (feature) q.set('feature', feature);
        return get(`${P(p)}/kits/by-kind/${enc(kind)}/${enc(id)}${q.size ? `?${q}` : ''}`);
      },
      download: (p, kind, id) => `${P(p)}/kits/by-kind/${enc(kind)}/${enc(id)}?download=1`,
      propose: (p, kind, body) => post(`${P(p)}/kits`, { kind, ...body }),
      review: (p, kind, id, body) => post(`${P(p)}/kits/by-kind/${enc(kind)}/${enc(id)}/review`, body),
      trial: (p, kind, id, body) => post(`${P(p)}/kits/by-kind/${enc(kind)}/${enc(id)}/trial`, body),
      apply: (p, kind, id, body) => post(`${P(p)}/kits/by-kind/${enc(kind)}/${enc(id)}/apply`, body),
      threads: (p, kind, id) => get(`${P(p)}/kits/by-kind/${enc(kind)}/${enc(id)}/threads`),
      openThread: (p, kind, id, body) => post(`${P(p)}/kits/by-kind/${enc(kind)}/${enc(id)}/threads`, body),
      threadAction: (p, kind, id, thread, body) => post(`${P(p)}/kits/by-kind/${enc(kind)}/${enc(id)}/threads/${enc(thread)}`, body),
    }));
  }
  registerDeriveSelector('kits', (record, settings) => {
    const trials = activeKitTrials(record);
    return {
      digests: kitDigests(record, settings),
      trials,
      hasActiveTrial: trials.length > 0,
    };
  });
}

function ensureKitKindsCss() {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.querySelector('link[href="/web/css/kit-kinds.css"]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/web/css/kit-kinds.css';
  document.head.append(link);
}

registerKitsWeb();

// ---------- Pattern A: Create kit dialog for all four kinds ----------

const createDrafts = new Map();
const MAX_SOURCE = 96 * 1024;
const SOURCE_ACCEPT = '.json,.md,.mdx,.txt,.html,.css,.csv,.yaml,.yml,.ts,.tsx,.js,.jsx,.swift';
const SOURCE_MODES = [
  { id: 'file', name: 'Project file or URL' },
  { id: 'attach', name: 'Attach a file' },
  { id: 'paste', name: 'Paste notes' },
];
const BUILD_STEPS = [
  { id: 'read', name: 'Reading the source', match: /Reading the supplied source/ },
  { id: 'draft', name: 'Drafting the kit from it', match: /Drafting/ },
  { id: 'check', name: 'Checking the candidate', match: /Checking/ },
];
const PLACEHOLDER_BY_KIND = {
  components: 'Add our design system from this Storybook. Buttons and fields first.',
  devices: 'Add a foldable mini device with closed and open poses from these hardware notes.',
  surfaces: 'Add iOS Home Screen widgets (small and medium) with timeline refresh rules.',
  presets: 'Add a small-batches preset with a 4 point allowance and analytics slot.',
};
const PASTE_BY_KIND = {
  components: 'Paste token tables, component notes or a story export.',
  devices: 'Paste screen dimensions, safe areas, hinge notes or hardware measurements.',
  surfaces: 'Paste widget family dimensions, tap rules and timeline refresh limits.',
  presets: 'Paste team cadence, slice limits, checklist items and sign-off rules.',
};
const sizeText = (n) => (n < 1024 ? `${n} bytes` : `${Math.round(n / 1024)} KB`);

/** Pattern A dialog: create a component, device, surface, or rule preset kit revision. */
export function createKitByKindDialog(ctx, { kind: initialKind = 'components', previous = null, onDone } = {}) {
  ensureKitKindsCss();
  const project = ctx.project().id;
  const typed = createDrafts.get(project) ?? { kind: initialKind, said: '', source: '', attachment: null, pasted: '', from: 'file', agent: undefined };
  typed.kind = initialKind;
  createDrafts.set(project, typed);
  let phase = 'ask';
  let job = null, error = '', timer = null, ticker = null, closed = false, result = null;
  let dlgApi = null;
  const landed = new Set();

  const said = h('textarea.ta.kc-said', {
    rows: 3, maxLength: 8000, value: typed.said, data: { k: 'kc-said' },
    attrs: { autofocus: '', 'aria-label': 'What the kit should be', placeholder: PLACEHOLDER_BY_KIND[typed.kind] ?? PLACEHOLDER_BY_KIND.components },
  });
  said.addEventListener('input', () => { typed.said = said.value; paintFoot(); });
  said.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } });
  const source = h('input.in', { value: typed.source, maxLength: 1200, data: { k: 'kc-source' }, attrs: { 'aria-label': 'Project file or public URL', placeholder: 'docs/specs.md or https://...' } });
  source.addEventListener('input', () => { typed.source = source.value; paintFoot(); });
  const paste = h('textarea.ta.kc-paste', { rows: 5, value: typed.pasted, data: { k: 'kc-paste' }, attrs: { 'aria-label': 'Kit notes', placeholder: PASTE_BY_KIND[typed.kind] ?? PASTE_BY_KIND.components } });
  paste.addEventListener('input', () => { typed.pasted = paste.value; paintFoot(); });
  const file = h('input.kc-file', { type: 'file', accept: SOURCE_ACCEPT, tabindex: '-1', attrs: { 'aria-hidden': 'true' } });
  file.addEventListener('change', () => take(file.files[0]));

  const view = h('div.kc');
  const foot = h('div.dlg-f.kc-f');

  async function take(attached) {
    typed.attachment = null;
    error = '';
    if (attached && attached.size > MAX_SOURCE) error = 'Attach a text export up to 96 KB.';
    else if (attached) {
      try { typed.attachment = { name: attached.name, text: await attached.text(), size: attached.size }; }
      catch { error = 'That file could not be read.'; }
    }
    paint();
  }

  const fromNow = () => (typed.from === 'attach' ? (typed.attachment ? { attachment: { name: typed.attachment.name, text: typed.attachment.text } } : null)
    : typed.from === 'paste' ? (typed.pasted.trim() ? { attachment: { name: 'Pasted kit notes.txt', text: typed.pasted } } : null)
      : (typed.source.trim() ? { source: typed.source.trim() } : null));
  const ready = () => Boolean(typed.said.trim() && fromNow());
  /** What the request still needs, as the items to mark. */
  const missing = () => [
    { el: said, fixed: () => Boolean(typed.said.trim()) },
    { el: view.querySelector('[data-k="kc-source"], [data-k="kc-paste"], [data-k="kc-drop"]'), fixed: () => Boolean(fromNow()) },
  ];

  function sourceBox() {
    if (typed.from === 'file') return h('div.kc-src', source, h('small', 'A file inside the project, or a public HTTPS page when web access is on in Agents and models.'));
    if (typed.from === 'paste') return h('div.kc-src', paste);
    const drop = h(`button.kc-drop${typed.attachment ? '.has' : ''}`, { type: 'button', data: { k: 'kc-drop' }, onclick: () => file.click() },
      icon(typed.attachment ? 'doc' : 'plus'),
      typed.attachment ? h('span', h('b', typed.attachment.name), h('small', `${sizeText(typed.attachment.size ?? typed.attachment.text.length)} · Choose another`))
        : h('span', h('b', 'Choose a file, or drop it here'), h('small', 'A static doc, spec file or notes, up to 96 KB')));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); take(e.dataTransfer.files[0]); });
    return h('div.kc-src', drop, file);
  }

  function paintAsk() {
    const mine = getState().me?.agent ?? null;
    said.placeholder = previous ? 'Describe what should change in the next revision.' : (PLACEHOLDER_BY_KIND[typed.kind] ?? PLACEHOLDER_BY_KIND.components);
    paste.placeholder = PASTE_BY_KIND[typed.kind] ?? PASTE_BY_KIND.components;
    repaint(view,
      previous ? null : h('div.kc-l', h('b', 'Kind'),
        segmented('kc-kind', 'Kit kind', KIND_OPTIONS, typed.kind, (next) => { typed.kind = next; paint(); })),
      h('label.kc-l', h('b', previous ? 'What should change' : `What the ${KIND_NOUN[typed.kind]} is`), said),
      h('div.kc-l', h('b', 'Where it comes from'),
        segmented('kc-from', 'Where it comes from', SOURCE_MODES, typed.from, (id) => { typed.from = id; paint(); }),
        sourceBox()),
      h('div.kc-agent', h('b', 'Agent'),
        agentPicker({
          key: 'kc-agent', label: 'Agent for this kit', providers: ctx.providers(),
          value: typed.agent !== undefined ? typed.agent : mine,
          inherit: mine ? null : { label: 'Kit routing', hint: 'from Agents and models' },
          onPick: (next) => { typed.agent = next; },
        }),
        h('small', 'Runs on your subscription. Usually one to three minutes.')),
      error ? h('p.kc-err', { attrs: { role: 'alert' } }, icon('x'), error) : null);
  }

  function stepState(status) {
    const seen = (job?.events ?? []).filter((e) => e.type === 'status').map((e) => e.text ?? '');
    const at = Math.max(0, ...BUILD_STEPS.map((s, i) => (seen.some((t) => s.match.test(t)) ? i : -1)));
    return BUILD_STEPS.map((s, i) => ({ ...s, state: status === 'done' ? 'done' : i < at ? 'done' : i === at ? 'now' : 'next' }));
  }

  function paintBuilding() {
    const started = job?.started ? Date.parse(job.started) : Date.now();
    repaint(view, h('div.kc-run',
      h('blockquote.kc-q', typed.said.trim()),
      h('ol.kc-steps', stepState().map((s) => {
        const fresh = s.state === 'done' && !landed.has(s.name);
        if (fresh) landed.add(s.name);
        return h(`li.${s.state}${fresh ? '.fresh' : ''}`, h('i', s.state === 'done' ? icon('ok') : null), h('span', s.name));
      })),
      h('div.kc-live', spinner(), h('span', job?.events?.findLast((e) => e.type === 'status')?.text ?? 'Starting'), h('b.kc-clock.mono', clock(Date.now() - started))),
      h('small', 'You can close this. The kit keeps building and appears under Kits.')));
  }

  function paintDone() {
    const checks = result?.report?.checks ?? [];
    const failing = checks.filter((c) => !c.ok);
    repaint(view, h('div.kc-done',
      h('div.kc-badge', icon('kit')),
      h('h3', `${result?.kit?.name ?? result?.id ?? 'The kit'} is ready to review`),
      h('p', failing.length ? `${failing.length} of ${checks.length} checks need a look before approval.` : `All ${checks.length || 5} checks pass. Compare it beside a built-in and approve it when it looks right.`),
      checks.length ? h('ul.kc-checks', checks.map((c) => h(`li${c.ok ? '.ok' : '.no'}`, h('i', icon(c.ok ? 'ok' : 'x')), c.name))) : null,
      h('small.mono', result?.id ?? '')));
  }

  function paintFailed() {
    repaint(view, h('div.kc-fail', { attrs: { role: 'alert' } },
      h('p', h('b', job?.state === 'stopped' ? 'Stopped. ' : 'No kit this time. '), error || 'The agent stopped without saying why.'),
      h('small', 'Your request is kept. Change the source or pick another agent, then try again.')));
  }

  function paintFoot() {
    const parts = phase === 'ask' ? [
      h('button.btn', { type: 'button', data: { k: 'kc-cancel' }, onclick: () => dlgApi.close(null) }, 'Cancel'),
      held(h('button.btn.pri', { type: 'button', data: { k: 'kc-send' }, onclick: send }, previous ? 'Ask for a revision' : 'Create kit', h('kbd', `${modKey()} ⏎`)), { ready, missing }),
    ] : phase === 'building' ? [
      h('button.btn', { type: 'button', data: { k: 'kc-stop' }, onclick: stop }, icon('stop'), 'Stop'),
      h('button.btn', { type: 'button', data: { k: 'kc-hide' }, onclick: () => dlgApi.close(null) }, 'Close'),
    ] : phase === 'done' ? [
      h('button.btn', { type: 'button', data: { k: 'kc-close' }, onclick: () => dlgApi.close(null) }, 'Close'),
      h('button.btn.pri', { type: 'button', data: { k: 'kc-review' }, onclick: () => { dlgApi.close(null); onDone ? onDone(typed.kind, result.id) : ctx.showKit?.(result.id); } }, 'Review it'),
    ] : [
      h('button.btn', { type: 'button', data: { k: 'kc-close' }, onclick: () => dlgApi.close(null) }, 'Close'),
      h('button.btn.pri', { type: 'button', data: { k: 'kc-again' }, onclick: () => { phase = 'ask'; paint(); said.focus(); } }, 'Change and try again'),
    ];
    repaint(foot, ...parts);
  }

  function paint() {
    const before = view.dataset.phase;
    view.dataset.phase = phase;
    if (phase === 'ask') paintAsk();
    else if (phase === 'building') paintBuilding();
    else if (phase === 'done') paintDone();
    else paintFailed();
    paintFoot();
    if (before && before !== phase) enter(view.firstElementChild, { y: 8 });
  }

  async function send() {
    if (phase !== 'ask') return;
    if (!ready()) { pointAt(missing()); return; }
    error = '';
    const agent = typed.agent ?? undefined;
    try {
      const body = { said: typed.said.trim(), ...fromNow(), ...(previous ? { previous } : {}), ...(agent ? { agent } : {}) };
      const reply = typed.kind === 'components'
        ? await api.proposeKit(project, body)
        : await api.kitsByKind.propose(project, typed.kind, body);
      job = { id: jobId(reply), state: 'running', started: new Date().toISOString(), events: [] };
      phase = 'building';
      landed.clear();
      ticker = setInterval(() => {
        if (!closed && phase === 'building') {
          const clk = view.querySelector('.kc-clock');
          if (clk) clk.textContent = clock(Date.now() - Date.parse(job.started));
        }
      }, 1000);
      poll();
    } catch (problem) { error = problem.message; }
    if (!closed) paint();
  }

  async function poll() {
    if (!job?.id) return;
    try {
      const data = await api.job(job.id);
      job = { ...job, ...data };
      if (data.state === 'running') { timer = setTimeout(poll, 700); if (!closed) paint(); return; }
      clearInterval(ticker);
      if (data.state === 'done') {
        const id = data.result.id;
        createDrafts.delete(project);
        result = typed.kind === 'components'
          ? await api.kitRevision(project, id).catch(() => ({ id }))
          : await api.kitsByKind.revision(project, typed.kind, id).catch(() => ({ id }));
        phase = 'done';
        if (closed) toast(`${result.kit?.name ?? id} is ready to review.`, { action: { label: 'Review', on: () => (onDone ? onDone(typed.kind, id) : ctx.showKit?.(id)) }, ms: 9000 });
        ctx.kitsChanged?.();
      } else {
        error = data.state === 'stopped' ? 'The build was stopped. Nothing was stored.' : data.error;
        phase = 'failed';
        if (closed) toast(`The kit was not made: ${error}`, { quiet: true, ms: 7000 });
      }
    } catch (problem) {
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
    title: previous ? `Ask for a new ${KIND_NOUN[initialKind]} revision` : 'Create a kit',
    sub: previous ? `Of ${previous}. The agent reads its check findings and your request.` : 'Choose the kind and supply a source. An agent drafts the revision, checks it, and leaves it ready for review.',
    wide: true,
    cls: 'kc-dlg',
    body: (dlg) => {
      dlgApi = dlg;
      requestAnimationFrame(() => view.closest('.dlg')?.append(foot));
      return view;
    },
  }).then(() => { closed = true; clearTimeout(timer); clearInterval(ticker); });
}

// ---------- Pattern B: Short threads on device poses, surface forms, and preset parts ----------

const typedDrafts = new Map();

/** Pattern B thread on a device pose, surface form, or preset rule section. Visitors can suggest without generating. */
export function typedKitThreads(_ctx, { project, kind, kit, part, partName, isOwner, open }) {
  const key = `${project}/${kind}/${kit}/${part}`;
  const el = h('div.kt-threads');
  let threads = [], limits = { turns: 6, chars: 800 }, composing = false, sending = null, error = '', dead = false;

  const btnLabel = isOwner ? 'Comment' : 'Suggest';
  const btn = h('button.kt-btn', {
    type: 'button', data: { k: 'kt-comment' },
    attrs: { 'aria-label': `${btnLabel} on ${partName}` },
    onclick: () => { composing = true; paint(); el.querySelector('.kt-new textarea')?.focus(); },
  }, icon('plus'), h('span', btnLabel));

  const ofPart = () => threads.filter((t) => t.part === part);

  async function load() {
    try {
      const reply = await api.kitsByKind.threads(project, kind, kit);
      threads = reply.threads ?? [];
      limits = { turns: reply.turns ?? 6, chars: reply.chars ?? 800 };
    } catch (problem) { error = problem.message; }
    if (!dead) paint();
  }

  function composer({ thread, placeholder }) {
    const area = h('textarea.ta.kt-ta', {
      rows: 2, maxLength: limits.chars, value: typedDrafts.get(thread?.id ?? key) ?? '',
      data: { k: thread ? `kt-reply-${thread.id}` : 'kt-text' },
      attrs: { 'aria-label': thread ? 'Reply' : `${btnLabel} on ${partName}`, placeholder },
    });
    const count = h('small.kt-count');
    const submit = h('button.btn.sm.pri', { type: 'button', data: { k: thread ? `kt-send-${thread.id}` : 'kt-send' } },
      isOwner ? (thread ? 'Reply' : 'Send') : 'Post suggestion');
    const update = () => {
      typedDrafts.set(thread?.id ?? key, area.value);
      count.textContent = area.value.length > limits.chars * 0.8 ? `${limits.chars - area.value.length} left` : '';
      submit.disabled = !area.value.trim() || Boolean(sending);
    };
    const go = () => send(thread, area.value);
    area.addEventListener('input', update);
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); go(); }
      if (e.key === 'Escape' && !thread) { e.stopPropagation(); composing = false; paint(); btn.focus(); }
    });
    submit.addEventListener('click', go);
    update();
    return h('div.kt-compose',
      area,
      pathWarning(area),
      h('div.kt-go',
        !isOwner ? h('small.kr-muted', 'Suggestions are visible to the owner. Visitors do not run kit generation.') : null,
        count,
        thread ? null : h('button.btn.sm.quiet', { type: 'button', data: { k: 'kt-cancel' }, onclick: () => { composing = false; paint(); } }, 'Cancel'),
        submit));
  }

  async function send(thread, text) {
    if (!text.trim() || sending) return;
    sending = thread?.id ?? 'new';
    error = '';
    paint();
    try {
      if (thread) await api.kitsByKind.threadAction(project, kind, kit, thread.id, { action: isOwner ? 'reply' : 'suggest', text: text.trim() });
      else await api.kitsByKind.openThread(project, kind, kit, { part, text: text.trim() });
      typedDrafts.delete(thread?.id ?? key);
      composing = false;
    } catch (problem) { error = problem.message; }
    sending = null;
    await load();
  }

  async function close(thread, action) {
    if (sending || !isOwner) return;
    sending = thread.id;
    error = '';
    paint();
    try {
      const { thread: done } = await api.kitsByKind.threadAction(project, kind, kit, thread.id, { action });
      if (action === 'accept' && done.closed?.kit) open?.(done.closed.kit);
    } catch (problem) { error = problem.message; }
    sending = null;
    await load();
  }

  function commentRow(c) {
    return h(`div.kt-c${c.from === 'owner' ? '.me' : '.ag'}`,
      h('div.kt-who',
        h('b', c.by || (c.from === 'visitor' ? 'Visitor' : 'Owner')),
        c.seat ? h('small', c.seat) : null,
        c.suggestion ? h('span.kk-sug-tag', 'Suggestion') : null,
        h('time', { dateTime: c.at }, relTime(c.at))),
      h('p', c.text));
  }

  function threadCard(t) {
    const turnsUsed = t.comments.filter((c) => c.from === 'owner' || c.from === 'visitor').length;
    const turnsLeft = limits.turns - turnsUsed;
    const proposal = [...t.comments].reverse().find((c) => c.proposal)?.proposal;
    const body = t.comments.map(commentRow);
    if (t.status !== 'open') {
      return disclosure({
        key: `kt-old-${t.id}`, cls: 'kt-closed',
        summary: [h('b', t.status === 'accepted' ? `Accepted · ${t.closed?.kit ?? ''}` : 'Withdrawn'), h('span', t.comments[0]?.text ?? '')],
        body: () => h('div.kt-box.flat', body),
      });
    }
    return h('div.kt-box', { data: { thread: t.id } },
      body,
      turnsLeft > 0 ? composer({ thread: t, placeholder: isOwner ? 'Reply on this part' : 'Add a suggestion for the owner' })
        : h('p.kt-note', 'This thread has reached its turn limit.'),
      isOwner ? h('div.kt-end',
        h('small', turnsLeft > 0 ? `${plural(turnsLeft, 'reply', 'replies')} left` : ''),
        h('button.btn.sm.quiet', { type: 'button', data: { k: `kt-withdraw-${t.id}` }, disabled: Boolean(sending), onclick: () => close(t, 'withdraw') }, 'Withdraw'),
        proposal ? h('button.btn.sm.pri', { type: 'button', data: { k: `kt-accept-${t.id}` }, disabled: Boolean(sending), onclick: () => close(t, 'accept') }, icon('ok'), `Accept ${proposal.kit}`) : null) : null);
  }

  function paint() {
    if (dead) return;
    const list = ofPart();
    const live = list.filter((t) => t.status === 'open');
    const old = list.filter((t) => t.status !== 'open');
    btn.classList.toggle('on', composing);
    const badge = btn.querySelector('.kt-n');
    if (live.length && !badge) btn.append(h('i.kt-n', String(live.length)));
    else if (badge) { if (live.length) badge.textContent = String(live.length); else badge.remove(); }
    repaint(el,
      list.length || composing ? h('div.kt-h', h('b', `Notes on ${partName}`), h('small', live.length ? `${live.length} open` : old.length ? 'All closed' : '')) : null,
      live.map(threadCard),
      composing ? h('div.kt-box.kt-new', composer({ placeholder: isOwner ? `Note a change for ${partName}` : `Suggest a change for ${partName}` })) : null,
      error ? h('p.kr-error', { attrs: { role: 'alert' } }, error) : null,
      old.map(threadCard));
  }

  load();
  return { el, button: btn, refresh: load, destroy() { dead = true; } };
}

// ---------- Component contact sheet (preserved) ----------

function specimen(kit, part, label, state) {
  const sample = h('div.kr-sample');
  if (part) sample.innerHTML = renderKitSpecimen(kit, part, { label, state });
  if (!sample.firstElementChild) sample.append(h('small', 'No specimen'));
  return h('div.kr-specimen', cap(stateName[state]), sample);
}

function contactSheet(detail, reference, selected, selectPart, threads) {
  const part = detail.kit.catalog.find((p) => p?.node === selected);
  if (!part) return h('p', 'Select a part to see the contact sheet.');
  const ref = reference?.catalog?.find((entry) => entry.node === selected);
  const label = part.drawing?.label || ref?.drawing?.label || part.name;
  const states = KIT_STATES.filter((state) => Array.isArray(part.drawing?.states) && part.drawing.states.includes(state));
  const rows = states.length ? states : ['rest'];
  const parts = detail.kit.catalog.filter((entry) => typeof entry?.node === 'string');
  const width = Math.max(224, detail.kit.facts?.[part.size?.w]?.v || 0, reference?.facts?.[ref?.size?.w]?.v || 0);
  const proof = h(`div.kr-proof${width > 224 ? '.kr-wide' : ''}`, { style: { '--kr-stage': String(width) } }, [
    { name: 'SwiftUI', status: 'Built-in', kit: reference, part: ref },
    { name: detail.kit.name, status: 'Team revision', kit: detail.kit, part },
  ].map((side) => h('figure.kr-side',
    h('figcaption', h('b', side.name), h('small', side.status), side.kit === detail.kit && threads ? threads.button : null),
    h('div.kr-board', rows.map((state) => specimen(side.kit, side.part, label, state))),
    h('div.kr-binding', side.part ? disclosure({
      key: `kr-built-${side.status}`,
      summary: [cap('Built with'), h('b', side.part.built_with?.length > 55 ? side.part.name : side.part.built_with)],
      body: () => [h('p', side.part.built_with), h('small', side.kit.platform)],
    }) : h('small', 'No matching part')))));
  const motion = kitMotion(detail.kit, part);
  const play = motion && button('kr-motion', 'Show transition', () => {
    const el = proof.querySelector('.kr-side:nth-child(2) .wf-kit-part');
    if (!el) return;
    const scale = parseFloat(getComputedStyle(el).getPropertyValue('--wp')) || 1;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.getAnimations().forEach((animation) => animation.cancel());
    el.animate([{ width: `${motion.from * scale}px` }, { width: `${motion.to * scale}px` }], { duration: reduced ? 0 : motion.duration, easing: 'linear', fill: 'forwards' });
  });
  return h('div.kr-pad',
    h('div.kr-bar', h('div', cap('Contact sheet'), h('h3', 'Compare the controls')),
      h('div.kr-pick', h('span', 'Part'), picker('kr-part', 'Part', parts.map((entry) => ({ id: entry.node, name: entry.name })), selected, selectPart, { align: 'end' }))),
    proof,
    h('div.kr-bar.kr-meta', h('small', 'Same scale on both sides'), h('small', kitLimits(detail.kit, part)), play),
    threads?.el);
}

// ---------- Device, Surface, and Rule Preset comparisons ----------

function deviceComparison(detail, state, setState, threads) {
  const kit = detail.kit;
  const refKit = detail.reference?.kit ?? null;
  const poses = kit.states ?? [];
  const chosenPose = poses.find((s) => s.id === state.pose) ?? poses[0];
  if (!chosenPose) return h('p.kr-pad.kr-muted', 'This device kit has no poses.');
  const refPoses = refKit?.states ?? [];
  const refPose = refPoses.find((s) => s.id === chosenPose.id) ?? refPoses.find((s) => s.orient === chosenPose.orient) ?? refPoses[0];
  const fill = (r) => `<div style="display:grid;place-items:center;height:100%;font:500 0.55em var(--mono);color:var(--t3)">${r.id}</div>`;
  const maxDim = Math.max(
    DV.sizeForKit(kit, chosenPose.id).w,
    DV.sizeForKit(kit, chosenPose.id).h,
    refKit && refPose ? DV.sizeForKit(refKit, refPose.id).w : 0,
    refKit && refPose ? DV.sizeForKit(refKit, refPose.id).h : 0,
    24,
  );
  const fontSize = `${Math.max(3.2, Math.min(7.5, Math.round((165 / maxDim) * 10) / 10))}px`;

  const refBed = h('div.kk-bed-inner', { style: { fontSize } });
  if (refKit && refPose) refBed.innerHTML = DV.renderKit(refKit, refPose.id, fill, { guides: state.guides });
  else refBed.append(h('small.kr-muted', 'No built-in reference'));

  const candBed = h('div.kk-bed-inner', { style: { fontSize } });
  candBed.innerHTML = DV.renderKit(kit, chosenPose.id, fill, { guides: state.guides });

  const canAnimate = kit.motion && typeof kit.motion === 'object' && Array.isArray(kit.motion.states) && kit.motion.states.length >= 2;
  const nextPose = () => {
    const seq = canAnimate ? kit.motion.states : poses.map((p) => p.id);
    const idx = seq.indexOf(chosenPose.id);
    const targetPose = seq[(idx + 1) % seq.length];
    const dvEl = candBed.querySelector('.dv');
    if (dvEl) DV.setKitState(dvEl, kit, targetPose, fill, { guides: state.guides });
    setState({ pose: targetPose });
  };

  return h('div.kr-pad',
    h('div.kk-stage-bar',
      h('div', cap('Equal-scale comparison'), h('h3', 'Compare poses beside a built-in')),
      h('div.kk-controls',
        h('div.kr-pick', h('span', 'Pose'), picker('kk-pose', 'Device pose', poses.map((s) => ({ id: s.id, name: s.label })), chosenPose.id, (id) => setState({ pose: id }), { align: 'end' })),
        h(`button.kk-toggle${state.guides ? '.on' : ''}`, { type: 'button', data: { k: 'kk-guides' }, attrs: { 'aria-pressed': String(state.guides) }, onclick: () => setState({ guides: !state.guides }) }, 'Guides'),
        poses.length > 1 ? button('kk-turn', canAnimate ? 'Preview pose transition' : 'Next pose', nextPose) : null)),
    h('div.kk-compare',
      h('figure.kk-side',
        h('figcaption', h('b', refKit?.name ?? 'Built-in'), h('small', refPose ? `Built-in · ${refPose.label}` : 'Built-in')),
        h('div.kk-bed', refBed),
        h('div.kk-side-foot', h('span', refKit ? `${refKit.platform} · ${refKit.unit}` : ''), h('code', refKit?.id ?? ''))),
      h('figure.kk-side',
        h('figcaption', h('b', kit.name), h('small', `${statusName[detail.status]} · ${chosenPose.label}`), threads?.button ?? null),
        h('div.kk-bed', candBed),
        h('div.kk-side-foot', h('span', `${kit.platform} · ${kit.unit} · ${plural(chosenPose.regions?.length ?? 0, 'region')}`), h('code', kit.id)))),
    h('div.kr-bar.kr-meta',
      h('small', `Same scale on both sides (${fontSize} per em)`),
      h('small', kit.motion === 'static' ? `Static: ${kit.staticReason}` : `Continuous ${kit.motion?.type ?? 'pose'} with reduced-motion endpoints`)),
    threads?.el);
}

function surfaceComparison(detail, state, setState, threads) {
  const kit = detail.kit;
  const refKit = detail.reference?.kit ?? null;
  const forms = kit.forms ?? [];
  const form = forms.find((f) => f.id === state.form) ?? forms[0];
  if (!form) return h('p.kr-pad.kr-muted', 'This surface kit has no forms.');
  const refForm = refKit?.forms?.find((f) => f.id === form.id) ?? refKit?.forms?.find((f) => f.family === form.family) ?? refKit?.forms?.[0];
  const formStates = form.states ?? ['default'];
  const activeState = formStates.includes(state.surfaceState) ? state.surfaceState : formStates[0];
  const bounds = surfaceBounds(kit, form, { width: state.resizeW, height: state.resizeH });
  const scale = state.thumb ? 0.62 : 0.85;

  const refBed = h('div.kk-bed-inner');
  if (refKit && refForm) refBed.innerHTML = renderSurfaceForm(refKit, refForm.id, { state: activeState, scale, guides: state.guides, thumbnail: state.thumb });
  else refBed.append(h('small.kr-muted', 'No built-in reference'));

  const candBed = h('div.kk-bed-inner');
  candBed.innerHTML = renderSurfaceForm(kit, form.id, {
    state: activeState, scale, guides: state.guides, thumbnail: state.thumb,
    ...(bounds.resizable ? { width: bounds.w, height: bounds.h } : {}),
  });

  const resizeControls = bounds.resizable ? h('div.kk-resize',
    h('b', 'Bounded resize'),
    bounds.maxW > bounds.minW ? h('label', `Width ${Math.round(bounds.w)} ${kit.unit}`,
      h('input', { type: 'range', min: String(bounds.minW), max: String(bounds.maxW), value: String(Math.round(bounds.w)), oninput: (e) => setState({ resizeW: Number(e.target.value) }) })) : null,
    bounds.maxH > bounds.minH ? h('label', `Height ${Math.round(bounds.h)} ${kit.unit}`,
      h('input', { type: 'range', min: String(bounds.minH), max: String(bounds.maxH), value: String(Math.round(bounds.h)), oninput: (e) => setState({ resizeH: Number(e.target.value) }) })) : null) : null;

  return h('div.kr-pad',
    h('div.kk-stage-bar',
      h('div', cap('Same-scale surface preview'), h('h3', `${form.name} · ${kit.parentHost}`)),
      h('div.kk-controls',
        h('div.kr-pick', h('span', 'Form'), picker('kk-form', 'Surface form', forms.map((f) => ({ id: f.id, name: f.name })), form.id, (id) => setState({ form: id, resizeW: null, resizeH: null }), { align: 'end' })),
        h('div.kr-pick', h('span', 'State'), picker('kk-sstate', 'Surface state', formStates.map((s) => ({ id: s, name: s })), activeState, (id) => setState({ surfaceState: id }), { align: 'end' })),
        h(`button.kk-toggle${state.guides ? '.on' : ''}`, { type: 'button', data: { k: 'kk-sguides' }, attrs: { 'aria-pressed': String(state.guides) }, onclick: () => setState({ guides: !state.guides }) }, 'Zones'),
        h(`button.kk-toggle${state.thumb ? '.on' : ''}`, { type: 'button', data: { k: 'kk-thumb' }, attrs: { 'aria-pressed': String(state.thumb) }, onclick: () => setState({ thumb: !state.thumb }) }, 'Thumbnail'))),
    resizeControls,
    h('div.kk-compare',
      h('figure.kk-side',
        h('figcaption', h('b', refKit?.name ?? 'Built-in'), h('small', refForm ? `Built-in · ${refForm.name}` : 'Built-in')),
        h('div.kk-bed', refBed),
        h('div.kk-side-foot', h('span', refForm ? `${surfaceBounds(refKit, refForm).w} x ${surfaceBounds(refKit, refForm).h} ${refKit.unit}` : ''), h('code', refKit?.id ?? ''))),
      h('figure.kk-side',
        h('figcaption', h('b', kit.name), h('small', `${statusName[detail.status]} · ${form.name}`), threads?.button ?? null),
        h('div.kk-bed', candBed),
        // Zones are named here: a label drawn inside a small widget prints over its own text.
        h('div.kk-side-foot', h('span', `${Math.round(bounds.w)} x ${Math.round(bounds.h)} ${kit.unit} · ${form.interactiveZones?.length ? `Tap zones: ${form.interactiveZones.map((z) => z.label).join(', ')}` : 'No tap zones'}`), h('code', kit.id)))),
    h('div.kk-rules',
      h('div', h('b', 'Interaction rules'), h('p', `${(form.interaction?.allowed ?? []).join(', ')}. ${form.interaction?.note ?? ''}`)),
      h('div', h('b', 'Update rules'), h('p', `${form.update?.cause ?? ''}: ${form.update?.cadence ?? ''}${form.update?.budget ? ` (${form.update.budget})` : ''}`))),
    threads?.el);
}

function presetComparison(detail, list, state, setState, threads) {
  const kit = detail.kit;
  const comp = state.simOverride ?? detail.comparison;
  const trial = comp?.trial;
  const sel = trial?.selected;
  const pool = [...(trial?.releasedResults ?? []), ...(trial?.draftResults ?? [])];
  const sliceOptions = pool.map((r) => ({ id: r.featureId, name: `${r.title}${r.released ? ' (released)' : ''}` }));
  const allowanceVal = kit.facts?.[kit.allowance?.n]?.v;
  const inflightVal = kit.facts?.[kit.playbook?.inflight]?.v;
  const ownership = detail.partOwnership;

  return h('div.kr-pad',
    h('div.kk-stage-bar',
      h('div', cap('Real-slice preset comparison'), h('h3', 'Compare saved rules against candidate preset')),
      h('div.kk-controls',
        sliceOptions.length > 1
          ? h('div.kr-pick', h('span', 'Slice'), picker('kk-slice', 'Comparison slice', sliceOptions, sel?.featureId ?? '', (id) => setState({ slice: id }), { align: 'end' }))
          : null,
        threads?.button ?? null)),
    h('div.kk-preset-grid',
      h('div.kk-pbox',
        cap('Saved project rules'),
        h('h4', sel ? (sel.saved.pass ? 'Ready to hand off' : `${plural(sel.saved.failingCount, 'check')} failing`) : 'Current settings'),
        h('div.kk-pmetrics',
          sel?.saved?.totals ? h('span.kk-chip', `${sel.saved.totals.slice1} of ${sel.saved.totals.allowance ?? 'unset'} ${sel.saved.totals.unit}`) : null,
          sel?.saved?.steps ? h('span.kk-chip', `${sel.saved.steps.length} steps`) : null),
        h('p', comp?.sampleFallback ? 'No decided project slice yet. Showing sample slice comparison.' : `Evaluated on ${sel?.title ?? 'project slice'}.`)),
      h('div.kk-pbox.cand',
        cap(`Candidate · ${kit.name}`),
        h('h4', sel ? (sel.proposed.pass ? 'Ready to hand off' : `${plural(sel.proposed.failingCount, 'check')} failing`) : kit.name),
        h('div.kk-pmetrics',
          allowanceVal ? h('span.kk-chip', `Allowance ${allowanceVal} ${kit.unit}`) : null,
          inflightVal ? h('span.kk-chip', `In-flight ${inflightVal}`) : null,
          h('span.kk-chip', kit.staticReason || 'Static rules · no frame')),
        h('p', kit.allowance?.basis ?? ''))),
    sel?.readyChanges?.length ? h('div.kk-diff-list',
      cap('Changed ready lines'),
      sel.readyChanges.map((c) => h('div.kk-diff-item',
        h('b', c.label),
        h('small', `${c.beforePass ? 'Passed' : 'Failed'} → ${c.afterPass ? 'Passes' : 'Fails'}${c.afterDetail ? `: ${c.afterDetail}` : ''}`)))) : null,
    trial?.fieldDiff?.length ? h('div.kk-diff-list',
      cap('Playbook changes and owners'),
      trial.fieldDiff.map((d) => h('div.kk-diff-item',
        h('b', `${d.label} (${d.partLabel})`),
        h('small', `${d.before} → ${d.after}${d.owners?.length ? ` · Owner: ${d.owners.join(' + ')}` : ''}`)))) : null,
    ownership?.parts?.length ? h('p.kr-muted', `Applying for new slices touches: ${ownership.parts.map((p) => `${p.label} (${p.owners.length ? p.owners.join(' + ') : 'anyone'})`).join(', ')}.`) : null,
    sel?.proposed?.spec ? disclosure({
      key: 'kk-preset-spec', cls: 'kr-line',
      summary: [h('b', 'Rendered spec preview'), h('small', sel.specChanged ? 'Differs from saved' : 'Unchanged')],
      body: () => h('pre.kk-spec-pre', sel.proposed.spec),
    }) : null,
    threads?.el);
}

// ---------- Shared evidence panel ----------

function evidence(detail) {
  const review = detail.review;
  const reviewed = detail.status === 'approved';
  const checks = detail.report.checks.map(({ name, ok, detail: message, problems }) => ({
    name,
    state: ok ? (/^Static/i.test(message) ? message : 'Pass') : (detail.report.unavailable && name === 'Measurable' ? 'Could not measure' : 'Needs a fix'),
    lines: ok ? [message] : problems,
    failed: !ok,
  }));
  checks.push({
    name: 'Looks right beside the others',
    state: reviewed ? review.by : detail.status === 'built-in' ? 'Shipped' : 'Awaiting review',
    lines: reviewed
      ? [`${review.by} · ${review.seat} · ${new Date(review.at).toLocaleString()}`]
      : detail.status === 'built-in'
        ? ['Built-in reference shipped with Playout.']
        : [review?.note || 'Compare the candidate beside a built-in at the same scale before approving.'],
  });
  const source = (fact) => (typeof fact.source === 'string' ? fact.source : [fact.source?.publisher, fact.source?.location, fact.source?.revision ?? fact.source?.date].filter(Boolean).join(' · '));
  const facts = Object.entries(detail.kit.facts ?? {}).filter(([, item]) => item && typeof item === 'object');
  return h('div.kr-evidence',
    h('section.kr-card.kr-pad', h('h3', 'Review checks'), checks.map((check, i) => disclosure({
      key: `kr-check-${i}`, cls: `kr-line${check.failed ? '.bad' : ''}`, open: check.failed,
      summary: [h('b', check.name), h('small', check.state)],
      body: () => check.lines.map((line) => h('p', line)),
    }))),
    h('section.kr-card.kr-pad', h('h3', 'Measurement sources'),
      Array.isArray(detail.kit.sources) ? detail.kit.sources.map((line) => h('p.kr-muted', line)) : null,
      h('p.kr-muted', Object.entries(detail.counts ?? {}).map(([key, n]) => `${n} ${key}`).join(' · ')),
      detail.draft ? h('p.kr-muted', 'A majority of measurements are estimates. Layouts and specs carry "Draft kit."') : null,
      facts.map(([id, fact]) => disclosure({
        key: `kr-fact-${id}`, cls: 'kr-line',
        summary: [h('b', fact.label || id, ` · ${fact.v} ${fact.unit}`), h('small', fact.src)],
        body: () => [h('p', source(fact)), Array.isArray(fact.calc) ? h('p', fact.calc.join(' · ')) : null],
      }))));
}

// ---------- Main kitReview view ----------

export function kitReview(ctx) {
  ensureKitKindsCss();
  registerKitsWeb();
  const p = ctx.project().id;
  const el = h('div.kr');
  let kind = 'components';
  let list, detail, reference, chosen, part, mode, feature, error, dead = false, busy = false, loadedRevision, seat;
  let typedUi = { pose: null, form: null, surfaceState: 'default', guides: true, thumb: false, resizeW: null, resizeH: null, slice: null, simOverride: null };
  let threads = null;

  const canEdit = () => !ctx.readOnly();
  const canApprove = () => canEdit() && holds(ctx.me()?.seat, ['engineering', 'lead']);

  function threadsForComponent() {
    const want = kind === 'components' && detail?.report && part ? `c/${chosen}/${part}` : null;
    if (threads?.key === want) return threads?.view ?? null;
    threads?.view?.destroy();
    const name = detail?.kit.catalog?.find((entry) => entry?.node === part)?.name ?? part;
    threads = { key: want, view: want ? kitThreads(ctx, { project: p, kit: chosen, part, partName: name, canWrite: canEdit(), open: (id) => { mode = null; refresh(id, false, 'components'); } }) : null };
    return threads.view;
  }

  function threadsForTyped() {
    if (kind === 'components' || !detail) return null;
    const partId = kind === 'devices' ? (typedUi.pose ?? detail.kit.states?.[0]?.id ?? 'general')
      : kind === 'surfaces' ? (typedUi.form ?? detail.kit.forms?.[0]?.id ?? 'general')
        : 'playbook';
    const partName = kind === 'devices' ? (detail.kit.states?.find((s) => s.id === partId)?.label ?? partId)
      : kind === 'surfaces' ? (detail.kit.forms?.find((f) => f.id === partId)?.name ?? partId)
        : detail.kit.name;
    const want = `t/${kind}/${chosen}/${partId}/${canEdit()}`;
    if (threads?.key === want) return threads?.view ?? null;
    threads?.view?.destroy();
    threads = {
      key: want,
      view: typedKitThreads(ctx, { project: p, kind, kit: chosen, part: partId, partName, isOwner: canEdit(), open: (id) => { mode = null; refresh(id, false, kind); } }),
    };
    return threads.view;
  }

  async function refresh(id, retry = false, nextKind = kind) {
    const switchedKind = nextKind !== kind;
    kind = nextKind;
    const previous = chosen;
    if (switchedKind || (id && id !== previous)) {
      detail = null;
      mode = null;
      typedUi = { pose: null, form: null, surfaceState: 'default', guides: true, thumb: false, resizeW: null, resizeH: null, slice: null, simOverride: null };
    }
    if (switchedKind) chosen = undefined;
    const projectRevision = ctx.project().revision;
    busy = true;
    error = '';
    paint();
    try {
      if (kind === 'components') {
        list = await api.projectKits(p);
        const revisions = list.kits.filter((item) => item.status !== 'built-in');
        chosen = id ?? chosen ?? (revisions.some((item) => item.id === list.active) ? list.active : revisions.at(-1)?.id);
        if (chosen) {
          const [found, base] = await Promise.all([api.kitRevision(p, chosen, retry), reference ? null : api.kitRevision(p, 'swiftui')]);
          detail = found;
          if (base) reference = base.kit;
          if (previous !== chosen || !part) part = detail.kit.catalog.find((entry) => typeof entry?.node === 'string')?.node;
        }
      } else {
        list = await api.kitsByKind.list(p, kind);
        const teamRevs = list.kits.filter((item) => item.status !== 'built-in');
        chosen = id ?? chosen ?? teamRevs.at(-1)?.id ?? list.kits[0]?.id;
        if (chosen) {
          detail = await api.kitsByKind.revision(p, kind, chosen, { retry, feature: typedUi.slice });
          if (kind === 'devices' && !typedUi.pose) typedUi.pose = detail.kit.states?.[0]?.id ?? null;
          if (kind === 'surfaces' && !typedUi.form) typedUi.form = detail.kit.forms?.[0]?.id ?? null;
        }
      }
      loadedRevision = projectRevision;
    } catch (problem) { error = problem.message; }
    busy = false;
    paint();
  }

  async function mutate(work) {
    if (busy) return;
    busy = true;
    error = '';
    paint();
    try {
      await work();
      mode = null;
      await actions.openProject(p);
      await refresh(chosen, false, kind);
    } catch (problem) { error = problem.message; }
    busy = false;
    paint();
  }

  const openCreate = (prev = null) => createKitByKindDialog(ctx, {
    kind, previous: prev,
    onDone: (doneKind, doneId) => refresh(doneId, false, doneKind),
  });

  const currentName = (id) => list?.kits?.find((value) => value.id === id)?.name ?? id ?? 'None';
  const nameOf = (f) => list?.features?.find((item) => item.id === f)?.title ?? f;

  function confirmation() {
    if (kind === 'components' && (mode === 'replace' || mode === 'restore')) {
      const next = mode === 'restore' ? 'swiftui' : chosen;
      const entry = (id) => list.kits.find((item) => item.id === id);
      const value = (title, id) => h('div', cap(title), h('b', currentName(id)),
        id ? h('small', h('code', id), entry(id) ? ` · ${statusName[entry(id).status]}` : null) : null);
      return h('section.kr-card.kr-pad', cap('Project default'), h('h3', `Use ${currentName(next)} for new features?`),
        h('div.kr-values', value('Current', list.active), value('New', next)),
        h('p.kr-muted', 'Existing features keep their starting revision.'),
        group(button('kr-confirm-replace', `Use ${currentName(next)} for new features`, () => mutate(async () => {
          const project = ctx.project();
          await api.writeProjectFile(p, 'playout.json', fileText({ ...project.settings, kit: next }), fileBase(project, 'playout.json', 'kit-default'));
        }), true, busy), button('kr-back', 'Cancel', () => { mode = null; paint(); })));
    }
    if (kind !== 'components' && (mode === 'apply' || mode === 'restore')) {
      const restoring = mode === 'restore';
      const title = kind === 'presets'
        ? `Use ${detail.kit.name} for new slices?`
        : restoring ? `Restore built-in ${detail.target}?` : `Use ${detail.kit.name} as the team overlay for ${detail.target}?`;
      return h('section.kr-card.kr-pad',
        cap(kind === 'presets' ? 'Playbook preset' : 'Team overlay'),
        h('h3', title),
        h('p.kr-muted', kind === 'presets'
          ? 'Applies this preset to playout.json for new slices. Released slices and active pinned drafts keep their prior playbook.'
          : 'Replaces the active built-in for this target without overwriting it. Released slices keep their pinned digest; draft features are flagged for remeasurement.'),
        group(
          button('kr-confirm-apply', restoring ? 'Restore built-in' : (kind === 'presets' ? 'Use for new slices' : 'Apply overlay'), () => mutate(async () => {
            const project = ctx.project();
            await api.kitsByKind.apply(p, kind, chosen, {
              digest: detail.digest, restore: restoring, base: project.revision, requestId: newRequestId('kit-apply'),
            });
          }), true, busy),
          button('kr-back', 'Cancel', () => { mode = null; paint(); })));
    }

    const active = list.features.find((f) => f.trial?.id === chosen);
    const eligible = list.features.filter((f) => f.eligible && !f.trial).sort((a, b) => Number(a.invalidate) - Number(b.invalidate));
    const ending = Boolean(active);
    const selected = active ?? eligible.find((f) => f.id === feature) ?? eligible[0];
    const invalidate = selected?.invalidate;
    return h('section.kr-card.kr-pad', cap('Feature trial'), h('h3', ending ? `Trial on ${nameOf(active.id)}` : `Try ${detail.kit.name} on one feature`),
      ending || !eligible.length ? null : h('div.kr-pick', h('span', 'Feature'), picker('kr-feature', 'Feature', eligible.map((f) => ({ id: f.id, name: f.title })), selected.id, (id) => { feature = id; paint(); })),
      h('p.kr-muted', selected
        ? (ending ? 'Ending the trial restores the feature state preserved before the trial started.' : (invalidate ? 'Continuing marks this feature as an Unreviewed trial and confirms stage regeneration. Hand-off stays blocked until the trial ends.' : 'This feature uses the trial revision and stays marked Unreviewed until ended.'))
        : 'Create an editable feature or choose one that is not handed off.'),
      ending && selected ? h('a.lk', { href: `/p/${encodeURIComponent(p)}/f/${encodeURIComponent(selected.id)}` }, `Open ${nameOf(selected.id)}`) : null,
      group(
        button('kr-confirm-trial', ending ? 'End trial' : (invalidate ? 'Start trial and confirm' : 'Start trial'), () => mutate(() => (
          kind === 'components'
            ? api.trialKit(p, chosen, { feature: selected.id, digest: active?.trial.digest ?? detail.digest, end: ending, confirm: invalidate, base: selected.revision })
            : api.kitsByKind.trial(p, kind, chosen, { feature: selected.id, digest: active?.trial.digest ?? detail.digest, end: ending, confirm: invalidate, base: selected.revision })
        )), true, busy || !selected),
        button('kr-back', 'Back to review', () => { mode = null; paint(); })));
  }

  function actionsFor() {
    if (!canEdit()) return null;
    if (kind === 'components') {
      const active = list.features.some((f) => f.trial?.id === chosen);
      if (!detail.report?.ok) return group(
        detail.report?.unavailable ? button('kr-retry-checks', 'Retry checks', () => refresh(chosen, true, kind), false, busy) : null,
        button('kr-revise', 'Ask for a revision', () => openCreate(chosen)));
      if (detail.status === 'approved') return group(
        active ? button('kr-try', 'View feature trial', () => { mode = 'trial'; paint(); }) : null,
        list.active === chosen ? button('kr-restore', 'Use SwiftUI again', () => { mode = 'restore'; paint(); })
          : button('kr-replace', 'Use for new features', () => { mode = 'replace'; paint(); }, true));
      return group(
        button('kr-try', active ? 'View feature trial' : 'Try in one feature', () => { mode = 'trial'; paint(); }),
        canApprove() ? button('kr-approve', 'Approve revision', () => mutate(() => api.reviewKit(p, chosen, { action: 'approve', digest: detail.digest })), true, busy) : null);
    }

    if (detail.status === 'built-in') {
      return group(
        kind === 'presets' ? button('kr-preset-sim', 'Run slice trial', async () => {
          try {
            const out = await api.kitsByKind.trial(p, 'presets', chosen, { digest: detail.digest, feature: typedUi.slice });
            typedUi = { ...typedUi, simOverride: out.simulation };
            toast('Preset simulated with no disk changes.', { quiet: true });
            paint();
          } catch (problem) { error = problem.message; paint(); }
        }) : null,
        kind === 'presets' && canApprove() ? button('kr-apply-overlay', 'Use for new slices', () => { mode = 'apply'; paint(); }, true) : null,
        button('kr-revise', 'Create custom overlay', () => openCreate(chosen)));
    }

    const active = list.features.some((f) => f.trial?.id === chosen);
    if (!detail.report?.ok) {
      return group(
        detail.report?.unavailable ? button('kr-retry-checks', 'Retry checks', () => refresh(chosen, true, kind), false, busy) : null,
        button('kr-revise', 'Ask for a revision', () => openCreate(chosen)));
    }
    if (detail.status === 'approved') {
      return group(
        active ? button('kr-try', 'View feature trial', () => { mode = 'trial'; paint(); }) : null,
        detail.activeOverlay
          ? button('kr-restore', 'Restore built-in', () => { mode = 'restore'; paint(); })
          : button('kr-apply-overlay', kind === 'presets' ? 'Use for new slices' : 'Use as overlay', () => { mode = 'apply'; paint(); }, true));
    }
    return group(
      kind === 'presets'
        ? button('kr-preset-sim', 'Try on a slice', async () => {
          try {
            const out = await api.kitsByKind.trial(p, 'presets', chosen, { digest: detail.digest, feature: typedUi.slice });
            typedUi = { ...typedUi, simOverride: out.simulation };
            toast('Preset simulated with no disk changes.', { quiet: true });
            paint();
          } catch (problem) { error = problem.message; paint(); }
        })
        : button('kr-try', active ? 'View feature trial' : 'Try on one feature', () => { mode = 'trial'; paint(); }),
      canApprove() ? button('kr-approve', 'Approve revision', () => mutate(() => api.kitsByKind.review(p, kind, chosen, { action: 'approve', digest: detail.digest })), true, busy) : null);
  }

  function paint() {
    if (dead) return;
    const kindBar = h('div.kk-kinds',
      segmented('kk-kind', 'Kit kind', KIND_OPTIONS, kind, (next) => refresh(undefined, false, next)),
      canEdit() ? (() => {
        const importInput = h('input.kr-import', {
          type: 'file', hidden: true, accept: '.json,application/json',
          onchange: async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            if (file.size > 256 * 1024) { error = 'Import a kit file up to 256 KB.'; paint(); return; }
            try {
              const kit = JSON.parse(await file.text());
              const res = kind === 'components'
                ? await api.proposeKit(p, { kit })
                : await api.kitsByKind.propose(p, kind, { kit });
              await refresh(res.id, false, kind);
            } catch (problem) { error = problem.message; paint(); }
          },
        });
        return group(
          h('button.btn.sm.pri.kr-create', { type: 'button', data: { k: 'kr-ask' }, onclick: () => openCreate() }, icon('plus'), 'Create kit'),
          button('kr-import', 'Import JSON', () => importInput.click()),
          importInput);
      })() : h('small.kr-muted', 'Read-only seat · suggest changes in part threads below'));

    if (!list || (busy && !detail)) {
      return repaint(el, kindBar, errorLine(error),
        busy ? h('p.kr-muted', { role: 'status' }, `Reading ${KIND_NOUN[kind]}s...`) : button('kr-retry', 'Retry', () => refresh(chosen, false, kind)));
    }

    const stale = (list.staleDrafts ?? []).length ? h('div.kk-notice',
      h('span', h('b', 'Remeasurement recommended: '), `${plural(list.staleDrafts.length, 'draft feature')} still reference an older ${KIND_NOUN[kind]} digest (${list.staleDrafts.map((s) => s.title).join(', ')}). Released slices keep their pinned digest.`)) : null;

    const revisions = kind === 'components' ? list.kits.filter((entry) => entry.status !== 'built-in') : list.kits;
    const pick = revisions.length ? h('div.kr-pick',
      h('span', kind === 'components' ? 'Team revision' : 'Revision'),
      picker('kr-revision', 'Kit revision', revisions.map((entry) => ({
        id: entry.id,
        name: entry.name,
        hint: entry.activeOverlay ? 'Overlay' : statusName[entry.status],
      })), chosen, (id) => { mode = null; refresh(id, false, kind); }, { align: 'end' })) : null;

    const currentLabel = kind === 'components'
      ? currentName(list.active)
      : kind === 'presets'
        ? (list.activePreset?.id ? `${currentName(list.activePreset.id)} (active)` : 'Project settings')
        : (Object.keys(list.overlays ?? {}).length ? `${plural(Object.keys(list.overlays).length, 'active overlay')}` : 'Built-in defaults');
    const current = h('div.kr-bar.kr-current', h('p', cap(kind === 'components' ? 'Project default' : 'Active selection'), h('b', currentLabel)), pick);

    if (!detail) {
      return repaint(el, kindBar, current, stale, errorLine(error),
        h('div.kr-empty', icon('kit'), h('b', `No team ${KIND_NOUN[kind]} yet`),
          h('p.kr-muted', kind === 'components'
            ? 'Create one from a Storybook, a static export or a project file. Until then, layouts use the built-in SwiftUI kit.'
            : `Create a ${KIND_NOUN[kind]} from a project file, attachment or pasted notes.`),
          canEdit() ? h('button.btn.pri', { type: 'button', data: { k: 'kr-ask-empty' }, onclick: () => openCreate() }, icon('plus'), 'Create kit') : null));
    }

    if (mode) return repaint(el, kindBar, errorLine(error), confirmation());

    const setTypedUi = (patch) => {
      const sliceChanged = patch.slice !== undefined && patch.slice !== typedUi.slice;
      typedUi = { ...typedUi, ...patch };
      if (sliceChanged && kind === 'presets') refresh(chosen, false, 'presets');
      else paint();
    };

    const bodyView = kind === 'components'
      ? (detail.report ? contactSheet(detail, reference, part, (id) => { part = id; paint(); }, threadsForComponent()) : h('p.kr-pad.kr-muted', detail.source, ' · Import a complete revision to review this catalog.'))
      : kind === 'devices'
        ? deviceComparison(detail, typedUi, setTypedUi, threadsForTyped())
        : kind === 'surfaces'
          ? surfaceComparison(detail, typedUi, setTypedUi, threadsForTyped())
          : presetComparison(detail, list, typedUi, setTypedUi, threadsForTyped());

    const downloadHref = kind === 'components' ? api.kitDownload(p, chosen) : api.kitsByKind.download(p, kind, chosen);
    const extra = detail.status === 'unreviewed' && canApprove() ? disclosure({
      key: 'kr-return', cls: 'kr-return',
      summary: [h('b', 'Request changes'), h('small', 'A review note on this revision, kept with the kit')],
      body: () => {
        const field = h('textarea.ta', { name: 'note', rows: 2, required: true });
        return h('form', {
          onsubmit: (e) => {
            e.preventDefault();
            const note = field.value;
            mutate(() => (kind === 'components'
              ? api.reviewKit(p, chosen, { action: 'changes', digest: detail.digest, note })
              : api.kitsByKind.review(p, kind, chosen, { action: 'changes', digest: detail.digest, note })));
          },
        }, h('label', 'What should change?', field, pathWarning(field)),
        h('button.btn.sm', { type: 'submit' }, 'Record review note'));
      },
    }) : null;

    repaint(el, kindBar, current, stale, errorLine(error),
      h('section.kr-card',
        h('div.kr-bar.kr-title',
          h('b', detail.kit.name),
          h('code', detail.id),
          h('small.kr-flag', statusName[detail.status]),
          detail.activeOverlay ? h('small.kr-flag', 'Active overlay') : null,
          detail.draft ? h('small.kr-flag', 'Draft kit') : null),
        bodyView,
        h('div.kr-coverage.kr-muted', detail.kit.summary, Array.isArray(detail.kit.missing) && detail.kit.missing.length
          ? h('p', 'Missing coverage · ', detail.kit.missing.join(', ')) : null),
        h('div.kr-bar.kr-footer', h('a.lk', { href: downloadHref }, 'Export kit JSON'), actionsFor()),
        detail.status === 'unreviewed' && !canApprove() ? h('p.kr-pad.kr-muted', 'A local engineering or lead seat can approve this revision.') : null,
        extra),
      detail.report ? evidence(detail) : null);
  }

  return {
    el,
    sync() {
      const who = ctx.me()?.seat;
      if (!busy && loadedRevision !== ctx.project().revision) refresh(chosen, false, kind);
      else if (seat !== who) paint();
      seat = who;
    },
    show(id, nextKind = kind) { mode = null; refresh(id, false, nextKind); },
    destroy() { dead = true; threads?.view?.destroy(); },
  };
}
