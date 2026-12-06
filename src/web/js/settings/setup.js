// Help from an agent with the settings (spec 8.5). The person says what should change, from the section it is
// about or, for the whole project, from the page head; an agent proposes edits to the settings and the two files,
// shown before and after; nothing changes until the owner applies them, all at once or one by one.

import { api, ApiError, jobId, newRequestId } from '../api.js';
import { actions, getState, routingFor, select as pickState } from '../state.js';
import { clear, clock, enter, h, icon, modKey, plural, prose, relTime, spinner, toast } from '../ui.js';
import { templateName } from '../steps/common.js';
import { BUILTIN_TEMPLATES, changes as settingsChanges, clone, fileText, GUARANTEES, nearTemplate } from './model.js';
import { lineDiff } from './draft.js';
import { diffView } from './files.js';
import { note, repaint } from './parts.js';
import { held, pointAt } from './blocking.js';
import { registerPlaybookApi, renderTrialPanel } from './playbook.js';
import { printsObjects } from './templates.js';
import { evidenceView } from './history.js';
import { agentPicker, agentWords } from '../assist/agent.js';

const asks = new Map(); // project id → what was typed, kept while the page is open

const store = {
  get(id) { try { return JSON.parse(sessionStorage.getItem(`playout.setup.${id}`)); } catch { return null; } },
  set(id, value) { try { if (value) sessionStorage.setItem(`playout.setup.${id}`, JSON.stringify(value)); else sessionStorage.removeItem(`playout.setup.${id}`); } catch { /* private window */ } },
};

const EXAMPLES = [
  'We write user stories, not Gherkin.',
  'Nothing ships without a privacy sign-off.',
  'Our limit is one two-week sprint.',
  'Agents ask before adding any new dependency.',
];

/**
 * `focus` names the settings section it was asked from ("Allowance"): the agent is told to change only that.
 * Without it, the box is about the whole project. `hints` are lines that fill the text box; `onClose` hides it.
 */
export function setupBox(ctx, { focus = null, hints: lines = EXAMPLES, placeholder, examples: withExamples = !focus, onClose } = {}) {
  const project = ctx.project().id;
  const key = focus ? `${project}.${focus.toLowerCase().replace(/\W+/g, '-')}` : project;
  const typed = asks.get(key) ?? { said: '', examples: [], agent: undefined };
  asks.set(key, typed);
  const kind = focus ? `su-${key.split('.').at(-1)}` : 'su';

  let current = store.get(key); // { id, marks: { [index]: 'applied' | 'skipped' } }
  let result = null;     // the setup reply of a finished job
  let failure = null;    // { text, entry? }
  let sending = false;
  let applying = null;   // 'all' | index
  let refusal = {};      // index | 'all' → the server's sentence
  let trial = null;      // { loading, result, error, snapshotId } for "Try on a past slice"
  let savingProp = false;
  let said = current?.said ?? '';
  let dead = false;
  let poll = null;
  let tick = null;

  const label = focus ? `What should change in ${focus}` : 'How your team works';
  const text = h('textarea.ta.su-said', { rows: focus ? 2 : 3, maxLength: 8000, value: typed.said, data: { k: `${kind}-said` }, attrs: { 'aria-label': label, placeholder: placeholder ?? 'We write user stories, not Gherkin. Nothing ships without a privacy sign-off. Our limit is one sprint.' } });
  const exampleBox = h('div.su-examples');
  const hints = h('div.su-hints', lines.map((line) => h('button.su-hint', { type: 'button', onclick: () => { text.value = `${text.value.trim()}${text.value.trim() ? ' ' : ''}${line}`; typed.said = text.value; paintAsk(); text.focus(); } }, line)));
  const askRow = h('div.su-go');
  const form = h('div.su-form', text, hints, withExamples ? exampleBox : null, askRow);
  const stage = h('div.su-stage', { attrs: { 'aria-live': 'polite' } });
  const intro = h('p', focus
    ? 'Say what should change, in your own words. An agent proposes the edit and you see it before and after. Nothing changes until you apply it.'
    : 'Say how your team works, in your own words. An agent proposes changes to the settings and the two files. Nothing changes until you apply it.');
  const closer = onClose ? h('button.icon-btn.su-x', { type: 'button', data: { k: `${kind}-x` }, attrs: { 'aria-label': 'Close' }, onclick: () => onClose() }, icon('x')) : null;
  const el = h(`section.su${focus ? '.su-in' : '.card'}`, { id: focus ? null : 'st-setup', attrs: { 'aria-label': focus ? `Help with ${focus}` : 'Describe how your team works' } },
    h('div.su-h', h('div', h('h2', focus ? h('span.su-mark', icon('agent'), 'Help with this section') : 'Describe how your team works'), intro), closer),
    form, stage);

  function focusGeneral(focusText = false) {
    form.hidden = stage.hidden = intro.hidden = false;
    if (focusText === true) text.focus();
  }

  text.addEventListener('input', () => { typed.said = text.value; paintAsk(); });
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });

  function paintExamples() {
    repaint(exampleBox, typed.examples.map((value, i) => {
      const area = h('textarea.ta.mono.su-ex', { rows: 5, value, data: { k: `su-ex-${i}` }, attrs: { 'aria-label': `Example spec ${i + 1}`, placeholder: 'Paste a spec your team wrote and liked.' } });
      area.addEventListener('input', () => { typed.examples[i] = area.value; });
      area.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });
      return h('div.su-exw', area, h('button.pb-x', { type: 'button', data: { k: `su-exx-${i}` }, attrs: { 'aria-label': `Remove example ${i + 1}` }, onclick: () => { typed.examples.splice(i, 1); paintExamples(); } }, icon('x')));
    }), h('button.lk', { type: 'button', data: { k: 'su-addex' }, onclick: () => { typed.examples.push(''); paintExamples(); exampleBox.querySelector(`[data-k="su-ex-${typed.examples.length - 1}"]`)?.focus(); } }, icon('plus'), typed.examples.length ? 'Add another example' : 'Paste an example spec'));
  }

  const running = () => sending || (current && !result && !failure);
  const hasWords = () => Boolean(typed.said.trim());
  const unsaid = () => [{ el: text, fixed: hasWords }];

  /** The agent this request runs on: the one switched to here, else the owner's agent for help, else the routing. */
  function paintAsk() {
    const route = routingFor(ctx.project().settings, 'setup');
    const mine = getState().me?.agent ?? null;
    const value = typed.agent !== undefined ? typed.agent : mine;
    repaint(askRow,
      Object.assign(held(h(`button.btn.pri${sending ? '.busy' : ''}`, { type: 'button', data: { k: `${kind}-send` }, onclick: send }, 'Propose changes', h('kbd', `${modKey()} Enter`)), { ready: hasWords, missing: unsaid }), { disabled: Boolean(running()) }),
      agentPicker({ key: `${kind}-agent`, label: 'Agent for this request', providers: ctx.providers(), value, disabled: running(),
        inherit: mine ? null : { label: 'Project routing', hint: agentWords(route, ctx.providers()) },
        onPick: (next) => { typed.agent = next; } }),
      h('small', 'On your subscription. Usually about a minute.'));
  }

  async function send() {
    if (running()) return;
    if (!hasWords()) { pointAt(unsaid()); return; }
    sending = true;
    failure = null;
    result = null;
    refusal = {};
    said = typed.said.trim();
    actions.clearJob();
    paint();
    try {
      const examples = typed.examples.map((x) => x.trim()).filter(Boolean);
      const agent = typed.agent ?? undefined;
      const reply = await api.setup(project, { said, ...(examples.length ? { examples } : {}), ...(agent ? { agent } : {}), ...(focus ? { focus } : {}) });
      remember({ id: jobId(reply), said, marks: {} });
    } catch (error) {
      const busy = error instanceof ApiError && error.refused && error.body?.job?.kind === 'setup' ? error.body.job.id : null;
      if (typeof busy === 'string') remember({ id: busy, said: '', marks: {} });
      else failure = { text: error.message };
    }
    sending = false;
    if (dead) return;
    paint();
    watch();
    stage.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function remember(next) {
    current = next;
    store.set(key, next);
  }

  /** The job as the store follows it on the event stream, when it is this one. */
  const live = () => {
    const job = getState().job;
    return job && current && job.id === current.id ? job : null;
  };

  /** Asks the server about the job: the event stream is for progress, this is for the truth. */
  async function check() {
    if (dead || !current || result || failure) return;
    const id = current.id;
    try {
      const data = await api.job(id);
      if (dead || current?.id !== id) return;
      if (data.state === 'running') {
        if (!live()) actions._event('job', { id, kind: 'setup', stage: 'setup', state: 'running', started: data.started });
        return;
      }
      settle(data);
    } catch (error) {
      if (dead || current?.id !== id) return;
      if (error.status === 404) { failure = { text: 'The server no longer has this run, most likely because it was restarted. Ask again.' }; remember(null); paint(); }
    }
  }

  function settle(data) {
    if (data.state === 'done' && data.result?.changes) {
      result = { ...data.result, changes: [...data.result.changes] };
      // Corrections the person made before a reload are made again.
      for (const [i, id] of Object.entries(current?.fixed ?? {})) if (result.changes[i]) result.changes[i] = { ...result.changes[i], replace: result.changes[i].replace.replace(TEMPLATE, (_, a, __, z) => `${a}${id}${z}`) };
    }
    else failure = { text: data.state === 'stopped' ? 'Nothing was changed.' : data.error || 'The agent stopped without saying why.', stopped: data.state === 'stopped', entry: data.result };
    actions.clearJob();
    paint();
  }

  function watch() {
    clearInterval(poll);
    clearInterval(tick);
    if (!current || result || failure) return;
    poll = setInterval(check, 2500);
    tick = setInterval(paintClock, 1000);
    check();
  }

  const off = pickState((s) => s.job, (job) => {
    if (dead || !current || result || failure || !job || job.kind !== 'setup') return;
    // A job driven into the page (a test, or one the stream reported first) is followed too.
    if (job.id !== current.id) return;
    if (job.state === 'running') paintRunning();
    else if (job.state === 'failed' || job.state === 'stopped') settle({ state: job.state, error: job.error, result: job.entries.at(-1) });
    else check();
  });

  function paintClock() {
    const at = stage.querySelector('.su-clock');
    const job = live();
    if (at && job) at.textContent = clock(Date.now() - Date.parse(job.started));
  }

  function paintRunning() {
    const job = live();
    const lines = (job?.lines ?? []).slice(-3);
    repaint(stage, h('div.su-run',
      h('div.su-run-h', spinner(), h('b', sending ? 'Sending' : 'Reading what you said against your project'), h('span.su-clock.mono', job ? clock(Date.now() - Date.parse(job.started)) : ''),
        current ? h('button.btn.sm', { type: 'button', data: { k: 'su-stop' }, onclick: stop }, icon('stop'), 'Stop') : null),
      said ? h('blockquote', said) : null,
      h('ul.su-lines', lines.length ? lines.map((l) => h('li', l)) : h('li', 'Starting')),
      h('small', 'You can keep editing below. Nothing is written by this run.')));
  }

  async function stop() {
    try { await api.stopJob(current.id); } catch (error) { failure = { text: error.message }; paint(); }
    check();
  }

  function dismiss(keepText) {
    remember(null);
    result = failure = trial = null;
    refusal = {};
    if (!keepText) { typed.said = ''; typed.examples = []; text.value = ''; paintExamples(); }
    actions.clearJob();
    paint();
  }

  const currentText = (file) => (file === 'PROJECT.md' ? ctx.project().projectMd : file === 'AGENTS.md' ? ctx.project().teamMd : null);
  const lf = (s) => String(s ?? '').replace(/\r\n/g, '\n');
  // A proposed spec template is one more changed file, with its whole text before and after.
  const isTemplate = (c) => c.file.startsWith('templates/');
  const unsavedIn = (file) => (file === 'playout.json' ? ctx.drafts().settings.dirty() : Boolean(ctx.drafts().files[file]?.dirty()));
  /** Goes to the unsaved edits that hold a change back, marked until they are saved or discarded. */
  const showUnsaved = (file) => ctx.point(
    file === 'playout.json' ? null : file === 'PROJECT.md' ? 'product' : 'team',
    file === 'playout.json' ? 'save-bar' : `file:${file}`,
    () => !unsavedIn(file));
  function stale(c) {
    if (!isTemplate(c)) return c.find !== undefined && currentText(c.file) !== null && !lf(currentText(c.file)).includes(lf(c.find));
    const { settings, templates: files = [] } = ctx.project();
    if (c.before === null) return files.includes(c.file);
    if (!files.includes(c.file)) return true;
    // The text of a file can only be compared here when it is the one in use. The server compares any of them.
    return settings.playbook?.template === c.file && typeof settings.templateText === 'string' && lf(settings.templateText) !== lf(c.before);
  }

  const templates = () => (ctx.kits()?.templates?.length ? ctx.kits().templates : Object.keys(BUILTIN_TEMPLATES));
  const TEMPLATE = /("template"\s*:\s*")([^"]+)(")/;
  const namedBy = (change) => (change.file === 'playout.json' ? TEMPLATE.exec(change.replace)?.[2] ?? null : null);
  const knownTemplate = (id) => templates().includes(id) || (ctx.project().templates ?? []).includes(id)
    || (ctx.project().settings.playbook?.template === id && typeof ctx.project().settings.templateText === 'string');
  /** Which change of this proposal writes the template `id`, or -1. */
  const writes = (id) => result.changes.findIndex((c) => isTemplate(c) && c.file === id);
  /** A change naming a spec template there will be no file for would stop the spec from being written. */
  function badTemplate(change) {
    const id = namedBy(change);
    if (!id || knownTemplate(id)) return null;
    const at = writes(id);
    if (at >= 0) return current.marks[at] === 'skipped' ? { id, skipped: at } : null;
    return { id, near: nearTemplate(id) };
  }
  /** The template that has to be written along with change `i`: proposed here, named by it, not applied yet. */
  function brings(i) {
    const id = namedBy(result.changes[i]);
    if (!id || knownTemplate(id)) return -1;
    const at = writes(id);
    return at >= 0 && !current.marks[at] ? at : -1;
  }
  function correct(i, id) {
    result.changes[i] = { ...result.changes[i], replace: result.changes[i].replace.replace(TEMPLATE, (_, a, __, z) => `${a}${id}${z}`) };
    remember({ ...current, fixed: { ...current.fixed, [i]: id } });
    paint();
  }

  /** What a change to playout.json means, in the page's words, when it can be tried on the file as the app writes it. */
  function inWords(change) {
    if (change.file !== 'playout.json') return [];
    const before = ctx.project().settings;
    const source = fileText(before);
    try {
      let next;
      if (change.find === undefined) return [];
      if (!source.includes(lf(change.find))) return [];
      next = JSON.parse(source.replace(lf(change.find), () => lf(change.replace)));
      return settingsChanges(before, next, { kits: ctx.kits(), providers: ctx.providers() }).filter((c) => !c.minor);
    } catch {
      return [];
    }
  }

  /** One change as the server takes it. */
  const payload = (c) => (isTemplate(c) ? { file: c.file, before: c.before, after: c.after }
    : { file: c.file, ...(c.find === undefined ? {} : { find: c.find }), replace: c.replace, why: c.why });

  async function apply(which) {
    const asked = which === 'all' ? result.changes.map((c, i) => i).filter((i) => !current.marks[i]) : [which];
    if (!asked.length || applying !== null) return;
    const list = [...new Set([...asked, ...asked.map(brings).filter((i) => i >= 0)])].sort((a, b) => a - b);
    applying = which;
    refusal = {};
    paint();
    // What changed is measured from the settings as they were before the first change of this proposal.
    const before = current.from ?? clone(ctx.project().settings);
    try {
      const reply = await api.applySetup(project, list.map((i) => ({ ...payload(result.changes[i]), why: result.changes[i].why })), {
        base: current.base ?? result.base, requestId: `setup-${current.id}-${list.join('-')}`, proposalJob: current.id,
      });
      await actions.openProject(project, { quiet: true });
      const said = settingsChanges(before, ctx.project().settings, { kits: ctx.kits(), providers: ctx.providers() }).filter((c) => !c.minor);
      const marks = { ...current.marks };
      for (const i of list) marks[i] = 'applied';
      remember({ ...current, marks, from: before, effect: said, base: reply.revision, receipt: reply.receipt?.id });
    } catch (error) {
      refusal = { [which]: error.message };
    }
    applying = null;
    if (!dead) paint();
  }

  function mark(i, value) {
    const marks = { ...current.marks };
    if (value) marks[i] = value; else delete marks[i];
    remember({ ...current, marks });
    paint();
  }

  function changeCard(c, i) {
    const state = current.marks[i];
    const unsavedHere = !state && unsavedIn(c.file);
    const blocked = unsavedHere ? `You have unsaved edits in ${c.file}. Save or discard them first.`
      : !state && stale(c) ? (isTemplate(c) ? `${c.file} has changed since this was proposed, so it cannot be applied.` : `The text this replaces is no longer in ${c.file}, so it cannot be applied.`) : null;
    const unknown = state ? null : badTemplate(c);
    const added = (text) => lf(text).replace(/\n+$/, '').split('\n').map((t) => ({ t: '+', text: t }));
    const [was, now] = isTemplate(c) ? [c.before, c.after] : [c.find ?? null, c.replace];
    const diff = was === null ? added(now) : lineDiff(lf(was).replace(/\n+$/, ''), lf(now).replace(/\n+$/, ''));
    const kind = isTemplate(c) ? (c.before === null ? `A new spec template, saved as .playout/${c.file}` : `Changes the spec template .playout/${c.file}`)
      : c.find === undefined ? `Added to the end of ${c.file}` : `Replaces text in ${c.file}`;
    const along = state || unknown ? -1 : brings(i);
    const flaw = !state && isTemplate(c) ? printsObjects(c.after) : null;
    const alongFlaw = along >= 0 && Boolean(printsObjects(result.changes[along].after)); // the server refuses both
    const words = state ? [] : inWords(c);
    return h(`li.su-change${state ? `.${state}` : ''}`, { data: { change: String(i) } },
      h('div.su-c-h', h('i.tag', c.file), h('p', c.why),
        h('div.su-c-a', state === 'applied' ? h('span.su-done', icon('ok'), 'Applied')
          : state === 'skipped' ? [h('span.dimmer', 'Skipped'), h('button.lk', { type: 'button', data: { k: `su-unskip-${i}` }, onclick: () => mark(i, null) }, 'Bring back')]
            : [
              h('button.btn.sm.quiet', { type: 'button', data: { k: `su-skip-${i}` }, disabled: applying !== null, onclick: () => mark(i, 'skipped') }, 'Skip'),
              h(`button.btn.sm${applying === i ? '.busy' : ''}`, { type: 'button', data: { k: `su-apply-${i}` }, disabled: applying !== null || Boolean(blocked) || Boolean(unknown) || Boolean(flaw) || alongFlaw, onclick: () => apply(i) }, 'Apply'),
            ])),
      state ? null : [
        words.length ? h('ul.su-words', words.map((w) => h('li', h('b', w.label), h('s', w.before), icon('arrow'), h('span', w.after)))) : null,
        h('p.su-kind', kind),
        diffView(diff, `Change to ${c.file}`),
        flaw ? h('p.su-refused', { data: { flaw: '' } }, h('b', 'This template cannot be applied as it is. '), `${flaw} Skip it and ask again for it corrected, or write the template in the Playbook.`) : null,
        along >= 0 ? h('p.su-with', `Applying this also writes ${result.changes[along].file}, which it names.`) : null,
        alongFlaw ? h('p.su-with', 'That file cannot be applied as it is. Read the note on it first.') : null,
      ],
      blocked ? h('p.su-blocked', h('span', blocked), unsavedHere ? h('button.lk', { type: 'button', data: { k: `su-show-${i}` }, onclick: () => showUnsaved(c.file) }, 'Show me') : null) : null,
      unknown?.skipped !== undefined ? h('div.su-refused', h('p', h('b', `It names ${unknown.id}, which you skipped. `), 'Without that file the spec could not be written.'),
        h('button.btn.sm', { type: 'button', data: { k: `su-bring-${i}` }, onclick: () => mark(unknown.skipped, null) }, 'Bring the template back'))
        : unknown ? h('div.su-refused', h('p', h('b', `There is no spec template called “${unknown.id}”. `), 'Applied as it stands, writing the spec would fail.'),
          unknown.near ? h('button.btn.sm', { type: 'button', data: { k: `su-fix-${i}` }, onclick: () => correct(i, unknown.near) }, `Use ${templateName(unknown.near)} (“${unknown.near}”) instead`) : h('small', `Skip it and pick one in the playbook below: ${templates().join(', ')}.`)) : null,
      refusal[i] ? h('p.su-refused', { attrs: { role: 'alert' } }, h('b', 'Not applied. '), refusal[i]) : null);
  }

  const hasPlaybookChanges = () => (result?.changes ?? []).some((c) => c.file === 'playout.json' || isTemplate(c));

  async function runSetupTrial(snapshotId = null) {
    if (!result?.changes?.length) return;
    registerPlaybookApi();
    trial = { loading: true, result: null, error: null, snapshotId };
    paint();
    try {
      const activeChanges = result.changes.filter((_, i) => current.marks[i] !== 'skipped').map(payload);
      const data = await api.playbook.preview(project, {
        changes: activeChanges,
        base: current.base ?? result.base,
        ...(snapshotId ? { snapshotId } : {}),
      });
      trial = { loading: false, result: data, error: null, snapshotId: data.selectedId };
    } catch (error) {
      trial = { loading: false, result: null, error: error.message, snapshotId };
    }
    if (!dead) paint();
  }

  async function saveAsPlaybookProposal() {
    if (!result?.changes?.length || savingProp) return;
    registerPlaybookApi();
    savingProp = true;
    paint();
    try {
      const activeChanges = result.changes.filter((_, i) => current.marks[i] !== 'skipped').map(payload);
      await api.playbook.createProposal(project, {
        title: focus ? `${focus} proposal` : 'Playbook setup proposal',
        reason: said || result.reply || 'Proposed via Ask to change playbook.',
        source: 'setup',
        changes: activeChanges,
        base: current.base ?? result.base,
        requestId: newRequestId('setup-prop'),
      });
      toast('Saved as a playbook proposal for part approval.', { quiet: true });
    } catch (error) {
      refusal = { ...refusal, all: error.message };
    }
    savingProp = false;
    if (!dead) paint();
  }

  function paintResult() {
    const list = result.changes;
    const left = list.filter((_, i) => !current.marks[i]);
    const blockedAll = left.some((c) => unsavedIn(c.file) || stale(c) || badTemplate(c));
    const applied = Object.values(current.marks).filter((m) => m === 'applied').length;
    const trialBox = trial?.loading
      ? h('div.pb-trial', h('p.pb-trial-sub', 'Trying proposed playbook on past slices...'))
      : trial?.error
        ? h('div.pb-err', { attrs: { role: 'alert' } }, trial.error)
        : trial?.result
          ? renderTrialPanel(project, trial.result, {
              keyPrefix: `${kind}-tr`,
              onPickSnapshot: (id) => runSetupTrial(id),
              onClose: () => { trial = null; paint(); },
            })
          : null;
    repaint(stage, h('div.su-result',
      h('div.su-reply', icon('agent'), h('div', prose(result.reply || 'Here is what I would change.'))),
      list.length ? h('ol.su-changes', list.map(changeCard)) : h('p.sx-empty', 'It proposes no change to the settings or the files.'),
      trialBox,
      result.allowanceEvidence ? h('div.hs-pad', h('b', 'Allowance evidence'), evidenceView(result.allowanceEvidence)) : null,
      current.effect?.length ? h('div.su-effect', h('b', 'Settings that changed'), h('ul.su-words', current.effect.map((w) => h('li', h('b', w.label), h('s', w.before), icon('arrow'), h('span', w.after))))) : null,
      result.refused?.length ? h('div.su-kept', h('h3', 'Not proposed: Playout keeps these'), h('ul', result.refused.map((r) => h('li', h('b', r.asked), GUARANTEES[r.guarantee - 1] ? h('span', `Kept: ${GUARANTEES[r.guarantee - 1]}`) : null, r.instead ? h('span', `Instead: ${r.instead}`) : null)))) : null,
      result.notes?.length ? h('ul.su-notes', result.notes.map((n) => h('li', n))) : null,
      refusal.all ? h('p.su-refused', { attrs: { role: 'alert' } }, h('b', 'Nothing was applied. '), refusal.all) : null,
      h('div.su-foot',
        hasPlaybookChanges() && left.length
          ? h(`button.btn.sm${trial?.loading ? '.busy' : ''}`, { type: 'button', data: { k: `${kind}-try-past` }, disabled: Boolean(trial?.loading), onclick: () => runSetupTrial() }, 'Try on a past slice')
          : null,
        hasPlaybookChanges() && left.length
          ? h(`button.btn.sm${savingProp ? '.busy' : ''}`, { type: 'button', data: { k: `${kind}-save-prop` }, disabled: savingProp, onclick: saveAsPlaybookProposal }, 'Save for part approval')
          : null,
        left.length > 1 ? h(`button.btn.pri${applying === 'all' ? '.busy' : ''}`, { type: 'button', data: { k: 'su-all' }, disabled: applying !== null || blockedAll, onclick: () => apply('all') }, `Apply all ${left.length}`) : null,
        h('button.btn.sm', { type: 'button', data: { k: 'su-again' }, disabled: applying !== null, onclick: () => { dismiss(true); text.focus(); } }, 'Ask again'),
        h('button.btn.sm.quiet', { type: 'button', data: { k: 'su-close' }, disabled: applying !== null, onclick: () => dismiss(false) }, left.length ? 'Throw the rest away' : 'Done'),
        applied ? h('small', `${plural(applied, 'change')} applied and written to .playout/.`) : null,
        current.receipt ? h('a.lk', { href: ctx.href('history', current.receipt) }, 'View receipt') : null)));
  }

  function paintFailure() {
    repaint(stage, h(`div.su-fail${failure.stopped ? '' : '.err'}`, { attrs: { role: 'alert' } },
      h('p', h('b', failure.stopped ? 'Stopped. ' : 'No proposal. '), failure.text),
      failure.entry?.tries ? h('small', `${plural(failure.entry.tries, 'try', 'tries')}${failure.entry.at ? `, started ${relTime(failure.entry.at)}` : ''}.`) : null,
      h('div.su-foot',
        held(h('button.btn.sm', { type: 'button', data: { k: 'su-retry' }, onclick: () => { remember(null); failure = null; send(); } }, 'Try again'), { ready: hasWords, missing: unsaid }),
        h('button.btn.sm.quiet', { type: 'button', data: { k: 'su-dismiss' }, onclick: () => dismiss(true) }, 'Dismiss'))));
  }

  function paint() {
    paintAsk();
    form.classList.toggle('away', Boolean(result));
    const before = stage.firstElementChild?.className;
    if (failure) paintFailure();
    else if (result) paintResult();
    else if (running()) paintRunning();
    else clear(stage);
    const after = stage.firstElementChild;
    if (after && after.className !== before) enter(after, { y: 10 });
  }

  paintExamples();
  // A reload in the middle of a run, or with a proposal still open, picks it up again.
  if (current?.id) watch();
  paint();

  return {
    el,
    sync() {
      if (ctx.readOnly()) el.hidden = true;
      if (!el.contains(document.activeElement) || !current) paint();
    },
    refresh: paint,
    destroy() {
      dead = true;
      clearInterval(poll);
      clearInterval(tick);
      off();
      if (getState().job?.kind === 'setup') actions.clearJob();
    },
    focus: () => focusGeneral(true),
    /** Whether a run or a proposal is open: the box stays shown while it is. */
    busy: () => Boolean(current),
    note: () => note('Help from an agent changes files only when you apply it.', 'rules'),
  };
}
