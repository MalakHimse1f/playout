import { KIT_STATES, kitLimits } from '/core/kit-checks.js';
import { kitMotion, renderKitSpecimen } from '/core/wire.js';
import { api, jobId } from '../api.js';
import { actions } from '../state.js';
import { h, plural } from '../ui.js';
import { fileText } from './model.js';
import { repaint, select } from './parts.js';

const requests = new Map();
const stateName = { rest: 'Rest', focus: 'Focus', disabled: 'Disabled' };
const statusName = { 'built-in': 'Built-in', legacy: 'Legacy, review to replace', approved: 'Approved', unreviewed: 'Unreviewed' };
const button = (key, label, onclick, primary = false, disabled = false) => h(`button.btn.sm${primary ? '.pri' : ''}`, { type: 'button', data: { k: key }, onclick, disabled }, label);
const group = (...children) => h('div.kr-actions', children);
const cap = (text) => h('small.kr-cap', text);
const errorLine = (text) => text ? h('p.kr-error', { attrs: { role: 'alert' } }, text) : null;

export function kitSetup(ctx, { close, saved }) {
  const project = ctx.project().id;
  const request = requests.get(project) ?? { said: '', source: '', attachment: null };
  requests.set(project, request);
  let previous, error, current, timer, dead = false, sending = false;
  const reply = h('div.kr-request-status', { attrs: { 'aria-live': 'polite' } });
  const said = h('textarea.ta', { rows: 3, value: request.said, maxLength: 8000, data: { k: 'kr-said' },
    placeholder: 'Add our design system from this Storybook.', oninput: (e) => { request.said = e.target.value; } });
  const source = h('input.in', { value: request.source, maxLength: 1200, data: { k: 'kr-source' },
    placeholder: 'docs/Controls.stories.mdx', oninput: (e) => { request.source = e.target.value; } });
  const file = h('input', { type: 'file', accept: '.json,.md,.mdx,.txt,.html,.css,.csv,.yaml,.yml,.ts,.tsx,.js,.jsx,.swift', data: { k: 'kr-attach' }, onchange: async (e) => {
    const attached = e.target.files[0];
    request.attachment = null;
    error = attached?.size > 96 * 1024 ? 'Attach a text export up to 96 KB.' : '';
    if (attached && !error) {
      try { request.attachment = { name: attached.name, text: await attached.text() }; }
      catch { error = 'That attachment could not be read.'; }
    }
    paint();
  } });
  const paste = h('textarea.ta', { rows: 3, data: { k: 'kr-paste' }, value: request.pasted ?? '',
    oninput: (e) => { request.pasted = e.target.value; } });
  const form = h('form.kr-request', { hidden: true, onsubmit: (e) => { e.preventDefault(); send(); } },
    h('h3', 'Add a component kit'),
    h('label', 'Ask the agent', said), h('label', 'Storybook URL or project file', source), h('label', 'Or attach a static export', file),
    h('details', h('summary', 'Paste design notes'), h('label', 'Design notes', paste)),
    reply);

  function paint() {
    const busy = sending || current?.state === 'running';
    const submit = h('button.btn.sm.pri', { type: 'submit', disabled: busy, data: { k: 'kr-send' } }, 'Prepare candidate');
    repaint(reply, request.attachment && !file.files.length ? h('small', `Attached ${request.attachment.name}`) : null,
      errorLine(error), busy ? h('p', { role: 'status' }, current?.events?.findLast((event) => event.type === 'status')?.text ?? 'Reading the supplied source…') : null,
      group(busy ? button('kr-stop', 'Stop', stop, false, !current?.id) : submit, busy ? null : button('kr-cancel', 'Cancel', close)));
  }

  async function poll() {
    if (dead || !current?.id) return;
    try {
      const job = await api.job(current.id);
      if (dead) return;
      current = job;
      if (job.state === 'running') timer = setTimeout(poll, 600);
      else if (job.state === 'done') {
        current = null;
        saved(job.result.id);
      } else {
        current = null;
        error = job.state === 'stopped' ? 'The kit job was stopped.' : job.error;
      }
    } catch (problem) { current = null; error = problem.message; }
    paint();
  }

  async function send() {
    if (sending || current) return;
    const attachment = request.attachment ?? (request.pasted?.trim() ? { name: 'Pasted design notes.txt', text: request.pasted } : undefined);
    if (!request.said.trim() || !(request.source.trim() || attachment)) {
      error = 'Enter a request and supply a source, attachment or design notes.';
      paint();
      return;
    }
    sending = true;
    error = '';
    paint();
    try {
      const result = await api.proposeKit(project, { said: request.said, source: request.source, attachment, previous });
      current = { id: jobId(result), state: 'running' };
      poll();
    } catch (problem) { error = problem.message; }
    sending = false;
    paint();
  }

  async function stop() {
    try { await api.stopJob(current.id); }
    catch (problem) { error = problem.message; paint(); }
  }

  return {
    form,
    open(id) {
      previous = id;
      error = '';
      if (id && !request.said.trim()) { request.said = `Revise ${id} using the review findings.`; said.value = request.said; }
      form.hidden = false;
      paint();
      said.focus({ preventScroll: true });
    },
    hide() { form.hidden = true; },
    destroy() { dead = true; clearTimeout(timer); },
  };
}

function specimen(kit, part, label, state) {
  const sample = h('div.kr-sample');
  if (part) sample.innerHTML = renderKitSpecimen(kit, part, { label, state });
  if (!sample.firstElementChild) sample.append(h('small', 'No specimen'));
  return h('div.kr-specimen', cap(stateName[state]), sample);
}

function contactSheet(detail, reference, selected, selectPart) {
  const part = detail.kit.catalog.find((part) => part?.node === selected);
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
    h('figcaption', h('b', side.name), h('small', side.status)),
    h('div.kr-board', rows.map((state) => specimen(side.kit, side.part, label, state))),
    h('div.kr-binding', side.part ? h('details',
      h('summary', cap('Built with'), h('b', side.part.built_with?.length > 55 ? side.part.name : side.part.built_with)),
      h('p', side.part.built_with), h('small', side.kit.platform)) : h('small', 'No matching part')))));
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
      h('label.kr-pick', 'Part', select('kr-part', 'Part', parts.map((entry) => ({ id: entry.node, name: entry.name })), selected, selectPart))),
    proof,
    h('div.kr-bar.kr-meta', h('small', 'Same scale on both sides'), h('small', kitLimits(detail.kit, part)), play));
}

function evidence(detail) {
  const review = detail.review;
  const reviewed = detail.status === 'approved';
  const checks = detail.report.checks.map(({ name, ok, detail: message, problems }) => ({
    name, state: ok ? (message === 'Static' ? 'Static' : 'Pass') : name === 'Measurable' && detail.report.unavailable ? 'Could not measure' : 'Needs a fix',
    lines: ok ? [message] : problems, failed: !ok,
  }));
  checks.push({ name: 'Looks right beside the others', state: reviewed ? review.by : 'Awaiting review',
    lines: reviewed ? [`${review.by} · ${review.seat} · ${new Date(review.at).toLocaleString()}`]
      : [review?.note || 'Compare the controls at the same scale, including the smallest label and disabled state.'] });
  const source = (fact) => typeof fact.source === 'string' ? fact.source : [fact.source?.publisher, fact.source?.location, fact.source?.revision ?? fact.source?.date].filter(Boolean).join(' · ');
  const facts = Object.entries(detail.kit.facts ?? {}).filter(([, item]) => item && typeof item === 'object');
  return h('div.kr-evidence',
    h('section.kr-card.kr-pad', h('h3', 'Review checks'), checks.map((check) => h('details.kr-line', { open: check.failed },
      h('summary', h('b', check.name), h('small', check.state)), check.lines.map((line) => h('p', line))))),
    h('section.kr-card.kr-pad', h('h3', 'Measurement sources'),
      Array.isArray(detail.kit.sources) ? detail.kit.sources.map((line) => h('p.kr-muted', line)) : null,
      h('p.kr-muted', Object.entries(detail.counts).map(([key, n]) => `${n} ${key}`).join(' · ')),
      detail.draft ? h('p.kr-muted', 'A majority of the measurements are estimates. Layouts and specs carry “Draft kit.”') : null,
      facts.map(([id, fact]) => h('details.kr-line', h('summary', h('b', fact.label || id, ` · ${fact.v} ${fact.unit}`), h('small', fact.src)),
        h('p', source(fact)), Array.isArray(fact.calc) ? h('p', fact.calc.join(' · ')) : null))));
}

export function kitReview(ctx) {
  const p = ctx.project().id;
  const el = h('div.kr');
  let list, detail, reference, chosen, part, mode, feature, error, dead = false, busy = false, loadedRevision, seat;

  async function refresh(id, retry = false) {
    const previous = chosen;
    if (id && id !== previous) detail = null;
    const projectRevision = ctx.project().revision;
    busy = true;
    error = '';
    paint();
    try {
      list = await api.projectKits(p);
      const revisions = list.kits.filter((item) => item.status !== 'built-in');
      chosen = id ?? chosen ?? (revisions.some((item) => item.id === list.active) ? list.active : revisions.at(-1)?.id);
      if (chosen) {
        const [found, base] = await Promise.all([api.kitRevision(p, chosen, retry), reference ? null : api.kitRevision(p, 'swiftui')]);
        detail = found;
        if (base) reference = base.kit;
        if (previous !== chosen || !part) part = detail.kit.catalog.find((entry) => typeof entry?.node === 'string')?.node;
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
      await refresh(chosen);
    } catch (problem) { error = problem.message; }
    busy = false;
    paint();
  }

  const currentName = (id) => list?.kits.find((value) => value.id === id)?.name ?? id ?? 'None';
  const canEdit = () => !ctx.readOnly();
  const canApprove = () => canEdit() && ['engineering', 'lead'].includes(ctx.me()?.seat);
  const nameOf = (f) => list.features.find((item) => item.id === f)?.title ?? f;

  function confirmation() {
    if (mode === 'replace' || mode === 'restore') {
      const next = mode === 'restore' ? 'swiftui' : chosen;
      const entry = (id) => list.kits.find((item) => item.id === id);
      const value = (title, id) => h('div', cap(title), h('b', currentName(id)),
        id ? h('small', h('code', id), entry(id) ? ` · ${statusName[entry(id).status]}` : null) : null);
      return h('section.kr-card.kr-pad', cap('Project default'), h('h3', `Use ${currentName(next)} for new features?`),
        h('div.kr-values', value('Current', list.active), value('New', next)),
        h('p.kr-muted', 'Existing features keep their starting revision.'),
        group(button('kr-confirm-replace', `Use ${currentName(next)} for new features`, () => mutate(async () => {
          const project = ctx.project();
          await api.writeProjectFile(p, 'playout.json', fileText({ ...project.settings, kit: next }), { base: project.revision, requestId: crypto.randomUUID() });
        }), true, busy), button('kr-back', 'Cancel', () => { mode = null; paint(); })));
    }
    const active = list.features.find((f) => f.trial?.id === chosen);
    const eligible = list.features.filter((f) => f.eligible && !f.trial).sort((a, b) => Number(a.invalidate) - Number(b.invalidate));
    const ending = Boolean(active);
    const selected = active ?? eligible.find((f) => f.id === feature) ?? eligible[0];
    const invalidate = selected?.invalidate;
    return h('section.kr-card.kr-pad', cap('Feature trial'), h('h3', ending ? `Trial on ${nameOf(active.id)}` : `Try ${detail.kit.name} on one feature`),
      ending || !eligible.length ? null : h('label.kr-pick', 'Feature', select('kr-feature', 'Feature', eligible.map((f) => ({ id: f.id, name: f.title })), selected.id,
        (id) => { feature = id; paint(); })),
      h('p.kr-muted', selected ? (invalidate ? 'Continuing clears the generated stages and decisions. Run Research, Decide and Layout again for this feature.' : 'This feature’s first drawings use its trial revision.')
        : 'Create a feature or choose one that is still in progress.'),
      ending && selected ? h('a.lk', { href: `/p/${encodeURIComponent(p)}/f/${encodeURIComponent(selected.id)}` }, `Open ${nameOf(selected.id)}`) : null,
      group(button('kr-confirm-trial', ending ? (invalidate ? 'End trial and clear drawings' : 'End trial') : (invalidate ? 'Start trial and clear drawings' : 'Start trial'),
        () => mutate(() => api.trialKit(p, chosen, { feature: selected.id, digest: active?.trial.digest ?? detail.digest, end: ending, confirm: invalidate })), true, busy || !selected),
      button('kr-back', 'Back to review', () => { mode = null; paint(); })));
  }

  function actionsFor() {
    if (!canEdit()) return null;
    const active = list.features.some((f) => f.trial?.id === chosen);
    if (!detail.report?.ok) return group(
      detail.report?.unavailable ? button('kr-retry-checks', 'Retry checks', () => refresh(chosen, true), false, busy) : null,
      button('kr-revise', 'Ask for a revision', () => ctx.askKit(chosen)));
    if (detail.status === 'approved') return group(active ? button('kr-try', 'View feature trial', () => { mode = 'trial'; paint(); }) : null,
      list.active === chosen ? button('kr-restore', 'Use SwiftUI again', () => { mode = 'restore'; paint(); })
        : button('kr-replace', 'Use for new features', () => { mode = 'replace'; paint(); }, true));
    return group(button('kr-try', active ? 'View feature trial' : 'Try in one feature', () => { mode = 'trial'; paint(); }),
      canApprove() ? button('kr-approve', 'Approve revision', () => mutate(() => api.reviewKit(p, chosen, { action: 'approve', digest: detail.digest })), true, busy) : null);
  }

  function paint() {
    if (dead) return;
    const change = h('input.kr-import', { type: 'file', hidden: true, accept: '.json,application/json', onchange: async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 256 * 1024) { error = 'Import a kit file up to 256 KB.'; paint(); return; }
      try {
        const kit = JSON.parse(await file.text());
        const result = await api.proposeKit(p, { kit });
        await refresh(result.id);
      } catch (problem) { error = problem.message; paint(); }
    } });
    const header = canEdit() ? h('div.kr-bar', group(
      button('kr-ask', 'Ask to add a kit', () => ctx.askKit(), !detail),
      button('kr-import', 'Import kit', () => change.click()), change)) : null;
    if (!list || (busy && !detail)) return repaint(el, header, errorLine(error),
      busy ? h('p.kr-muted', { role: 'status' }, 'Reading component kits…') : button('kr-retry', 'Retry', () => refresh()));
    const revisions = list.kits.filter((entry) => entry.status !== 'built-in');
    const picker = revisions.length ? h('label.kr-pick', 'Team revision', select('kr-revision', 'Team revision',
      revisions.map((entry) => ({ id: entry.id, name: `${entry.name} · ${entry.id}` })), chosen, (id) => { mode = null; refresh(id); })) : null;
    const current = h('div.kr-bar.kr-current', h('p', cap('Project default'), h('b', currentName(list.active))), picker);
    if (!detail) return repaint(el, header, current, errorLine(error), h('p.kr-muted', 'Supply a Storybook, static export or project file to draft a team kit.'));
    if (mode) return repaint(el, header, errorLine(error), confirmation());
    const extra = detail.status === 'unreviewed' && canApprove() ? h('details.kr-return',
      h('summary', 'Request changes'), h('form', { onsubmit: (e) => {
        e.preventDefault();
        const note = e.currentTarget.elements.namedItem('note').value;
        mutate(() => api.reviewKit(p, chosen, { action: 'changes', digest: detail.digest, note }));
      } }, h('label', 'What should change?', h('textarea.ta', { name: 'note', rows: 2, required: true })),
      h('button.btn.sm', { type: 'submit' }, 'Record review note'))) : null;
    repaint(el, header, current, errorLine(error),
      h('section.kr-card',
        h('div.kr-bar.kr-title', h('b', detail.kit.name), h('code', detail.id), h('small.kr-flag', statusName[detail.status]), detail.draft ? h('small.kr-flag', 'Draft kit') : null),
        detail.report ? contactSheet(detail, reference, part, (id) => { part = id; paint(); })
          : h('p.kr-pad.kr-muted', detail.source, ' · Import a complete revision to review this catalog.'),
        h('div.kr-coverage.kr-muted', detail.kit.summary, Array.isArray(detail.kit.missing) && detail.kit.missing.length
          ? h('p', 'Missing coverage · ', detail.kit.missing.join(', ')) : null),
        h('div.kr-bar.kr-footer', h('a.lk', { href: api.kitDownload(p, chosen) }, 'Export kit JSON'), actionsFor()),
        detail.status === 'unreviewed' && !canApprove() ? h('p.kr-pad.kr-muted', 'A local engineering or lead seat can approve this revision.') : null,
        extra),
      detail.report ? evidence(detail) : null);
  }

  return {
    el,
    sync() {
      const who = ctx.me()?.seat;
      if (!busy && loadedRevision !== ctx.project().revision) refresh();
      else if (seat !== who) paint();
      seat = who;
    },
    show(id) { mode = null; refresh(id); },
    destroy() { dead = true; },
  };
}
