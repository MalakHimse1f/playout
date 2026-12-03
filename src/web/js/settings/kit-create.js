// Create a component kit: a dialog that asks what the kit is and where it comes from, runs on the owner's agent
// for help (switchable right here), shows the build in place, and ends with the revision ready to review.
// Closing it mid-build is fine: the build goes on, and a note says when it is ready.

import { api, jobId } from '../api.js';
import { getState } from '../state.js';
import { clock, dialog, enter, h, icon, modKey, toast } from '../ui.js';
import { agentPicker } from '../assist/agent.js';
import { repaint, segmented } from './parts.js';

const requests = new Map(); // project id → what was typed, kept while the page is open
const MAX = 96 * 1024;
const ACCEPT = '.json,.md,.mdx,.txt,.html,.css,.csv,.yaml,.yml,.ts,.tsx,.js,.jsx,.swift';
const SOURCES = [
  { id: 'file', name: 'Project file or URL' },
  { id: 'attach', name: 'Attach a file' },
  { id: 'paste', name: 'Paste notes' },
];
// What the server says as it works, matched to the steps shown.
const STEPS = [
  { id: 'read', name: 'Reading the source', match: /Reading the supplied source/ },
  { id: 'draft', name: 'Drafting the kit from it', match: /Drafting/ },
  { id: 'check', name: 'Checking every specimen', match: /Checking/ },
];
const size = (n) => (n < 1024 ? `${n} bytes` : `${Math.round(n / 1024)} KB`);

/** Opens the dialog. `previous` asks for a new revision of that kit, with its check findings. */
export function createKitDialog(ctx, { previous = null } = {}) {
  const project = ctx.project().id;
  const typed = requests.get(project) ?? { said: '', source: '', attachment: null, pasted: '', from: 'file', agent: undefined };
  requests.set(project, typed);
  let phase = 'ask'; // ask | building | done | failed
  let job = null, error = '', timer = null, ticker = null, closed = false, result = null;
  let api_ = null;
  const landed = new Set(); // steps already shown done, so a repaint does not stamp them again

  const said = h('textarea.ta.kc-said', { rows: 3, maxLength: 8000, value: typed.said, data: { k: 'kc-said' }, attrs: { autofocus: '', 'aria-label': 'What the kit should be',
    placeholder: previous ? 'Make the buttons 48 points tall and add a destructive style.' : 'Add our design system from this Storybook. Buttons and fields first.' } });
  said.addEventListener('input', () => { typed.said = said.value; paintFoot(); });
  said.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } });
  const source = h('input.in', { value: typed.source, maxLength: 1200, data: { k: 'kc-source' }, attrs: { 'aria-label': 'Project file or public URL', placeholder: 'docs/Controls.stories.mdx or https://…' } });
  source.addEventListener('input', () => { typed.source = source.value; paintFoot(); });
  const paste = h('textarea.ta.kc-paste', { rows: 5, value: typed.pasted, data: { k: 'kc-paste' }, attrs: { 'aria-label': 'Design notes', placeholder: 'Paste token tables, component notes or a story export.' } });
  paste.addEventListener('input', () => { typed.pasted = paste.value; paintFoot(); });
  const file = h('input.kc-file', { type: 'file', accept: ACCEPT, tabindex: '-1', attrs: { 'aria-hidden': 'true' } });
  file.addEventListener('change', () => take(file.files[0]));

  const view = h('div.kc');
  const foot = h('div.dlg-f.kc-f');

  async function take(attached) {
    typed.attachment = null;
    error = '';
    if (attached && attached.size > MAX) error = 'Attach a text export up to 96 KB.';
    else if (attached) {
      try { typed.attachment = { name: attached.name, text: await attached.text(), size: attached.size }; }
      catch { error = 'That file could not be read.'; }
    }
    paint();
  }

  const fromNow = () => (typed.from === 'attach' ? (typed.attachment ? { attachment: { name: typed.attachment.name, text: typed.attachment.text } } : null)
    : typed.from === 'paste' ? (typed.pasted.trim() ? { attachment: { name: 'Pasted design notes.txt', text: typed.pasted } } : null)
      : (typed.source.trim() ? { source: typed.source.trim() } : null));
  const ready = () => Boolean(typed.said.trim() && fromNow());

  function sourceBox() {
    if (typed.from === 'file') return h('div.kc-src', source, h('small', 'A file inside the project, or a public HTTPS page when web access is on in Agents and models.'));
    if (typed.from === 'paste') return h('div.kc-src', paste);
    const drop = h(`button.kc-drop${typed.attachment ? '.has' : ''}`, { type: 'button', data: { k: 'kc-drop' }, onclick: () => file.click() },
      icon(typed.attachment ? 'doc' : 'plus'),
      typed.attachment ? h('span', h('b', typed.attachment.name), h('small', `${size(typed.attachment.size ?? typed.attachment.text.length)} · Choose another`))
        : h('span', h('b', 'Choose a file, or drop it here'), h('small', 'A static story, token file or notes, up to 96 KB')));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); take(e.dataTransfer.files[0]); });
    return h('div.kc-src', drop, file);
  }

  function paintAsk() {
    const mine = getState().me?.agent ?? null;
    repaint(view,
      h('label.kc-l', h('b', previous ? 'What should change' : 'What the kit is'), said),
      h('div.kc-l', h('b', 'Where it comes from'),
        segmented('kc-from', 'Where it comes from', SOURCES, typed.from, (id) => { typed.from = id; paint(); }),
        sourceBox()),
      h('div.kc-agent', h('b', 'Agent'),
        agentPicker({ key: 'kc-agent', label: 'Agent for this kit', providers: ctx.providers(), value: typed.agent !== undefined ? typed.agent : mine,
          inherit: mine ? null : { label: 'Component kit routing', hint: 'from Agents and models' }, onPick: (next) => { typed.agent = next; } }),
        h('small', 'Runs on your subscription. Usually one to three minutes.')),
      error ? h('p.kc-err', { attrs: { role: 'alert' } }, icon('x'), error) : null);
  }

  function step(status) {
    const seen = (job?.events ?? []).filter((e) => e.type === 'status').map((e) => e.text ?? '');
    const at = Math.max(0, ...STEPS.map((s, i) => (seen.some((t) => s.match.test(t)) ? i : -1)));
    return STEPS.map((s, i) => ({ ...s, state: status === 'done' ? 'done' : i < at ? 'done' : i === at ? 'now' : 'next' }));
  }

  function paintBuilding() {
    const started = job?.started ? Date.parse(job.started) : Date.now();
    repaint(view, h('div.kc-run',
      h('blockquote.kc-q', typed.said.trim()),
      h('ol.kc-steps', step().map((s) => {
        const fresh = s.state === 'done' && !landed.has(s.name);
        if (fresh) landed.add(s.name);
        return h(`li.${s.state}${fresh ? '.fresh' : ''}`, h('i', s.state === 'done' ? icon('ok') : null), h('span', s.name));
      })),
      h('div.kc-live', h('span.su-pulse', h('i'), h('i'), h('i')), h('span', job?.events?.findLast((e) => e.type === 'status')?.text ?? 'Starting'), h('b.kc-clock.mono', clock(Date.now() - started))),
      h('small', 'You can close this. The kit keeps building and appears under Component kits.')));
  }

  function paintDone() {
    const checks = result?.report?.checks ?? [];
    const failing = checks.filter((c) => !c.ok);
    repaint(view, h('div.kc-done',
      h('div.kc-badge', icon('kit')),
      h('h3', `${result?.kit?.name ?? result?.id ?? 'The kit'} is ready to review`),
      h('p', failing.length ? `${failing.length} of ${checks.length} checks need a look before it can be approved.` : `All ${checks.length || 5} checks pass. Compare it with the built-in kit and approve it when it looks right.`),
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
      h('button.btn', { type: 'button', data: { k: 'kc-cancel' }, onclick: () => api_.close(null) }, 'Cancel'),
      h('button.btn.pri', { type: 'button', data: { k: 'kc-send' }, disabled: !ready(), onclick: send }, previous ? 'Ask for a revision' : 'Create kit', h('kbd', `${modKey()} ⏎`)),
    ] : phase === 'building' ? [
      h('button.btn', { type: 'button', data: { k: 'kc-stop' }, onclick: stop }, icon('stop'), 'Stop'),
      h('button.btn', { type: 'button', data: { k: 'kc-hide' }, onclick: () => api_.close(null) }, 'Close'),
    ] : phase === 'done' ? [
      h('button.btn', { type: 'button', data: { k: 'kc-close' }, onclick: () => api_.close(null) }, 'Close'),
      h('button.btn.pri', { type: 'button', data: { k: 'kc-review' }, onclick: () => { api_.close(null); ctx.showKit(result.id); } }, 'Review it'),
    ] : [
      h('button.btn', { type: 'button', data: { k: 'kc-close' }, onclick: () => api_.close(null) }, 'Close'),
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
    if (!ready() || phase !== 'ask') return;
    error = '';
    const agent = typed.agent ?? undefined;
    try {
      const reply = await api.proposeKit(project, { said: typed.said.trim(), ...fromNow(), ...(previous ? { previous } : {}), ...(agent ? { agent } : {}) });
      job = { id: jobId(reply), state: 'running', started: new Date().toISOString(), events: [] };
      phase = 'building';
      landed.clear();
      ticker = setInterval(() => { if (!closed && phase === 'building') view.querySelector('.kc-clock') && (view.querySelector('.kc-clock').textContent = clock(Date.now() - Date.parse(job.started))); }, 1000);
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
        requests.delete(project);
        result = await api.kitRevision(project, id).catch(() => ({ id }));
        phase = 'done';
        if (closed) toast(`${result.kit?.name ?? id} is ready to review.`, { action: { label: 'Review', on: () => ctx.showKit(id) }, ms: 9000 });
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
    title: previous ? 'Ask for a new revision' : 'Create a component kit',
    sub: previous ? `Of ${previous}. The agent reads its check findings and your request, and drafts the next revision.` : 'Describe the kit. An agent drafts it from your source, checks it, and leaves it ready for you to review.',
    wide: true,
    cls: 'kc-dlg',
    body: (dlg) => {
      api_ = dlg;
      requestAnimationFrame(() => view.closest('.dlg')?.append(foot));
      return view;
    },
  }).then(() => { closed = true; });
}
