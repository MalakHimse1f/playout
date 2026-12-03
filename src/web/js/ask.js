// The ask box: a question about the open feature, answered by an agent. It never changes the record's
// decisions; the run's cost is noted like any run's.

import * as C from '/core/capabilities.js';
import * as R from '/core/record.js';
import { formatOptionSize, isAgentTime } from '/core/sizing.js';
import { api, jobId } from './api.js';
import { keepProposal, registerCapabilitiesWeb, reviewAddition } from './capabilities.js';
import { disclosure } from './controls.js';
import { getState, select, subscribe } from './state.js';
import { lookedAs, lookup, providerName } from './steps/common.js';
import { clear, clock, dialog, footingTag, h, icon, keys, modKey, plural, prose, toast } from './ui.js';

const TYPED = 2000;
const STORE = 'playout.ask.';

const threads = new Map(); // "project/feature" → entries of this visit
let panel = null;          // { key, el, paint, close, input }

const currentKey = () => {
  const { project, feature } = getState();
  return project && feature ? `${project.id}/${feature.id}` : null;
};

function thread(key) {
  if (!threads.has(key)) {
    let list = [];
    try { list = JSON.parse(sessionStorage.getItem(STORE + key)) ?? []; } catch { list = []; }
    threads.set(key, list);
    for (const entry of list) {
      if (entry.state === 'running') follow(key, entry);
      if (entry.state === 'sending') Object.assign(entry, { state: 'failed', error: 'The page was reloaded before the question was sent.' });
    }
  }
  return threads.get(key);
}

function save(key) {
  try { sessionStorage.setItem(STORE + key, JSON.stringify(thread(key).slice(-20))); } catch { /* storage full or off: the visit still has it */ }
}

const changed = (key) => { save(key); if (panel?.key === key) panel.paint(); };

/** Puts the answer's addition on the feature, so it survives a reload and can be reviewed and added. */
async function keep(key, entry) {
  const [p, f] = key.split('/');
  entry.keeping = true;
  delete entry.keepError;
  const kept = await keepProposal(p, f, entry.job, entry.q);
  entry.keeping = false;
  if (kept?.id) entry.proposal = kept.id;
  else entry.keepError = kept?.error ?? 'The addition could not be kept.';
  changed(key);
}

// ---------- where an answer comes from ----------

/** How this run looked things up, as the job records it. */
function lookedFrom(entry, job) {
  const said = lookedAs(job.events?.findLast((e) => e.entry?.lookup)?.entry ?? { provider: entry.looked?.provider, ...job });
  if (said) return said;
  // A job from before that was recorded says so only when it ran from memory; else it is what was set when it was sent.
  const missed = job.events?.find((e) => e.text?.startsWith('ask runs from memory'));
  if (!missed) return entry.looked ?? null;
  return { ...entry.looked, web: false, wanted: !missed.text.includes('web research is off') };
}

function lookedText(looked) {
  if (!looked) return null;
  if (looked.web) return 'Web search was on for this answer.';
  if (looked.wanted) return `Answered from memory. Web research is on, but only Claude Code can search the web, and the ask box runs on ${providerName({ id: looked.provider })}.`;
  return 'Answered from the project files and from memory. The web was not searched.';
}

// ---------- the run ----------

function apply(key, entry, job) {
  if (entry.state !== 'running' || !job) return;
  const line = job.line ?? [...(job.events ?? [])].reverse().find((e) => e.text && e.type !== 'text')?.text;
  if (job.state === 'running' || !job.state) {
    if (line && line !== entry.line) { entry.line = line; changed(key); }
    return;
  }
  // The tracked copy of a job carries no result; the next look at the server brings it.
  if (job.state === 'done' && typeof job.result?.answer !== 'string') return;
  entry.ended = Date.now();
  entry.state = job.state;
  if (job.state === 'done') Object.assign(entry, { result: job.result, looked: lookedFrom(entry, job) });
  if (job.state === 'done' && job.result?.proposal && !entry.proposal) keep(key, entry);
  if (job.state === 'failed') entry.error = job.error ?? job.result?.errors?.at(-1) ?? 'The run failed without saying why.';
  changed(key);
  if (entry.state === 'done' && panel?.key !== key && currentKey() === key) toast('Your question has an answer.', { action: { label: 'Show', on: () => open() }, ms: 6000 });
}

function follow(key, entry) {
  let asking = false;
  const tick = async () => {
    if (entry.state !== 'running') return stop();
    if (asking) return;
    asking = true;
    try {
      const reply = await api.job(entry.job);
      const job = reply.job && typeof reply.job === 'object' ? reply.job : reply;
      if (job.state === 'done' && typeof job.result?.answer !== 'string') Object.assign(job, { state: 'failed', error: 'The run ended without an answer.' });
      apply(key, entry, job);
    } catch (error) {
      if (error.status === 404) apply(key, entry, { state: 'failed', error: 'The server no longer has this run. Ask again.' });
    } finally {
      asking = false;
    }
  };
  const timer = setInterval(tick, 1500);
  const un = subscribe((s) => { if (s.job?.id === entry.job) apply(key, entry, s.job); });
  const stop = () => { clearInterval(timer); un(); };
}

async function send(key, question) {
  const list = thread(key);
  const entry = { q: question, at: Date.now(), state: 'sending', looked: lookup(getState().project?.settings, 'ask') };
  list.push(entry);
  changed(key);
  try {
    const [p, f] = key.split('/');
    const reply = await api.ask(p, f, question);
    Object.assign(entry, { state: 'running', job: jobId(reply) });
    follow(key, entry);
  } catch (error) {
    Object.assign(entry, { state: 'refused', error: error.message });
    if (panel?.key === key && !panel.input.value) panel.input.value = question;
  }
  changed(key);
}

// ---------- the panel ----------

function suggestions() {
  const { project, kits } = getState();
  const target = project?.settings?.targets?.at(-1);
  const device = kits?.devices?.find((d) => d.id === target?.id);
  const state = device?.states.find((s) => s.id === target?.states?.at(-1));
  return [
    device ? `What does this look like on ${device.name}${state && device.states.length > 1 ? `, ${state.label.toLowerCase()}` : ''}?` : 'What does this look like on the smallest screen?',
    'What is the riskiest assumption in this feature?',
    'What would it cost to add a reminder notification?',
  ];
}

function answerView(key, entry) {
  const { result, looked } = entry;
  const unit = getState().project?.settings?.unit ?? 'days';
  const targets = result.per_target ?? [];
  return [
    h('div.ak-answer', prose(result.answer)),
    h('p.ak-foot', footingTag(result.footing), h('span', result.footing === 'read' ? 'From sources named below.' : result.footing === 'stated' ? 'From what a person wrote.' : 'Not confirmed by anything that was read.')),
    looked ? h('p.ak-looked', lookedText(looked)) : null,
    targets.length ? disclosure({
      key: `ak-more-${entry.at}`, cls: 'ak-more', summary: `On each target (${targets.length})`,
      // kept on the answer itself, so it stays open while the panel repaints
      open: entry.targetsOpen, onToggle: (on) => { entry.targetsOpen = on; save(key); },
      body: targets.map((t) => h('div.ak-t',
        h('b', t.name || t.target, t.exists ? null : h('i.tag', 'no equivalent')),
        h('dl', [['Shows', t.shows], ['Taps', t.taps], ['Updates', t.updates], ['Needs', (t.needs ?? []).join(', ')]]
          .filter(([, v]) => v).map(([k, v]) => [h('dt', k), h('dd', v)])))),
    }) : null,
    result.adds?.length ? h('div.ak-adds', h('b', `It would add ${plural(result.adds.length, 'piece')} of work. Nothing was added.`),
      result.adds.map((a) => h('div.ak-add', h('span', h('strong', a.title), h('em', a.why)),
        a.cost ? h('span.ak-cost', { title: a.cost.basis ?? '' }, isAgentTime(unit)
          ? formatOptionSize(a.cost.size)
          : [`${a.cost.n} ${a.cost.n === 1 ? unit.replace(/s$/, '') : unit}`, a.cost.lo != null ? h('small', `${a.cost.lo} to ${a.cost.hi}`) : null]) : null))) : null,
    result.sources?.length ? h('p.ak-src', 'Sources: ', result.sources.map((s) => (s.ref ? `${s.title} (${s.ref})` : s.title)).join('; ')) : null,
    result.notes?.length ? h('ul.ak-notes', result.notes.map((n) => h('li', n))) : null,
    result.proposal ? additionView(key, entry) : null,
  ];
}

/** The foot of an answer that proposes an addition: where it stands, and Review addition. */
function additionView(key, entry) {
  const { feature, project } = getState();
  const record = feature?.record;
  const proposal = entry.proposal && record ? R.askProposals(record).find((p) => p.id === entry.proposal) : null;
  if (entry.keeping) return h('div.ak-rev', h('p', 'Keeping this addition on the feature'));
  if (!proposal) {
    return h('div.ak-rev.bad', h('p', entry.keepError ?? 'This addition is not on the feature yet.'),
      entry.job ? h('button.btn.sm', { type: 'button', data: { k: `ak-keep-${entry.at}` }, onclick: () => keep(key, entry) }, 'Keep this addition') : null);
  }
  const active = C.additionActive(record, proposal) && C.appliedFor(record, proposal.key)?.id === proposal.id;
  const other = !active && C.appliedFor(record, proposal.key) && C.additionActive(record, C.appliedFor(record, proposal.key));
  const missing = active ? (C.activeAdditions(record, project?.settings ?? {}).find((a) => a.proposal.id === proposal.id)?.missing.length ?? 0) : 0;
  const state = active
    ? (missing ? `In slice 1. ${missing === 1 ? 'One outcome needs' : `${missing} outcomes need`} describing.` : 'In slice 1.')
    : other ? 'An earlier answer about this is already in slice 1.' : 'Not in the slice. Nothing was added.';
  return h('div.ak-rev', h('p', state),
    h('button.btn.sm', { type: 'button', data: { k: `ak-review-${entry.at}` }, onclick: () => reviewAddition(proposal.id) }, active ? 'Review the addition' : 'Review addition'));
}

/** Answers kept on the feature that this visit does not have, newest last: they survive a reload. */
function keptEntries(list) {
  const record = getState().feature?.record;
  if (!record) return [];
  const known = new Set(list.map((e) => e.proposal).filter(Boolean));
  return R.askProposals(record).filter((p) => !known.has(p.id)).map((p) => ({
    q: p.question || 'Earlier question', at: Date.parse(p.createdAt) || 0, state: 'done', proposal: p.id, kept: true,
    result: { answer: p.answer || 'An earlier answer.', footing: p.footing ?? 'assumed', sources: p.sources ?? [], per_target: [], adds: [], notes: [], proposal: true },
  }));
}

function entryView(key, entry) {
  const again = () => h('button.btn.sm', { type: 'button', onclick: () => send(key, entry.q) }, 'Ask again');
  let body;
  if (entry.state === 'done') body = answerView(key, entry);
  else if (entry.state === 'sending') body = h('p.ak-wait', h('span.su-pulse', h('i'), h('i'), h('i')), 'Sending');
  else if (entry.state === 'running') {
    body = h('div.ak-run',
      h('p.ak-wait', h('span.su-pulse', h('i'), h('i'), h('i')), h('span', entry.line ?? 'An agent is reading the product files, the brief and research')),
      h('div.ak-run-f', h('span.ak-clock', { data: { at: entry.at } }, clock(Date.now() - entry.at)),
        h('button.btn.sm', {
          type: 'button', data: { k: 'ak-stop' },
          onclick: async (e) => { e.currentTarget.disabled = true; try { await api.stopJob(entry.job); } catch (error) { toast(error.message, { quiet: true }); } },
        }, icon('stop'), 'Stop')));
  } else if (entry.state === 'stopped') body = h('div.ak-bad', h('p', 'Stopped. There is no answer.'), again());
  else body = h('div.ak-bad', { attrs: { role: 'alert' } }, h('p', h('b', entry.state === 'refused' ? 'Not asked. ' : 'No answer. '), entry.error), again());
  return h('article.ak-e', h('h3', entry.q), body);
}

function open() {
  const key = currentKey();
  if (!key) return;
  if (panel?.key === key) return panel.input.focus();
  panel?.close();
  const before = document.activeElement;
  const { project, feature, me, view } = getState();
  if (!view?.has.ground) {
    return dialog({
      title: 'Ask about this feature',
      body: h('p', 'Research needs to read the project before an agent can answer. Choose Run research in the brief.'),
      actions: [{ label: 'Close' }, { label: 'Open the brief', primary: true, on: async () => {
        const { navigate } = await import('./app.js');
        navigate(`/p/${encodeURIComponent(project.id)}/f/${encodeURIComponent(feature.id)}/brief`);
        return true;
      } }],
    });
  }
  const cleanups = [];

  const log = h('div.ak-log', { attrs: { 'aria-live': 'polite' } });
  const input = h('textarea.ta.ak-q', { attrs: { rows: 2, maxlength: TYPED, 'aria-label': 'Your question', placeholder: 'Ask about this feature' } });
  const go = h('button.btn.pri.sm', { type: 'button', onclick: () => submit() }, 'Ask', h('kbd', 'Enter'));
  const hint = h('p.ak-small', me?.owner === false
    ? 'Runs an agent on the owner’s subscription. Nothing in the feature changes.'
    : 'Runs an agent on your own subscription. Nothing in the feature changes.',
  lookup(getState().project?.settings, 'ask').web ? ' Web search is on: the agent writes search queries from your question, brief and project files.' : null);
  const el = h('aside.ak', { attrs: { role: 'dialog', 'aria-label': 'Ask about this feature' } },
    h('header.ak-h', h('div', h('b', 'Ask'), h('span', { title: feature.record.title }, feature.record.title)),
      h('button.icon-btn', { type: 'button', attrs: { 'aria-label': 'Close' }, onclick: () => close() }, icon('x'))),
    log,
    h('footer.ak-f', h('div.ak-c', input, go),
      h('p.ak-small', 'It reads the whole feature, not the decision on screen. Name the one you mean.'),
      hint));

  const busy = () => thread(key).some((e) => e.state === 'running' || e.state === 'sending');

  function submit(text) {
    const question = (text ?? input.value).trim();
    if (!question) return input.focus();
    if (busy()) return toast('One question at a time. Wait for the answer, or stop it.', { quiet: true });
    if (text === undefined) input.value = '';
    send(key, question);
    input.focus();
  }

  let count = -1;
  function paint() {
    const list = [...keptEntries(thread(key)), ...thread(key)];
    const had = log.contains(document.activeElement) ? document.activeElement : null;
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    clear(log, list.length
      ? list.map((entry) => entryView(key, entry))
      : h('div.ak-none', h('p', 'Ask what this feature does on a target, what an addition would cost, or what has been assumed.'),
        suggestions().map((s) => h('button.ak-s', { type: 'button', onclick: () => submit(s) }, icon('arrow'), h('span', s)))));
    // A new question or a new answer is brought into view from its top.
    const last = log.querySelector('.ak-e:last-child');
    if (last && (list.length !== count || atEnd)) log.scrollTop = Math.min(log.scrollHeight, last.offsetTop - 12);
    count = list.length;
    go.disabled = busy();
    if (had && !log.contains(document.activeElement)) {
      const same = had.dataset.k ? log.querySelector(`[data-k="${CSS.escape(had.dataset.k)}"]`) : null;
      (same ?? input).focus({ preventScroll: true });
    }
  }

  function close() {
    if (panel?.el !== el) return;
    panel = null;
    cleanups.forEach((fn) => fn());
    const inside = el.contains(document.activeElement);
    el.classList.add('out');
    el.inert = true;
    setTimeout(() => el.remove(), 260);
    if (inside) before?.focus?.({ preventScroll: true });
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  });

  panel = { key, el, input, paint, close };
  document.body.append(el);
  paint();
  log.scrollTop = log.scrollHeight;
  input.focus({ preventScroll: true });
  cleanups.push(keys('Escape', close));
  const timer = setInterval(() => { for (const c of log.querySelectorAll('.ak-clock')) c.textContent = clock(Date.now() - Number(c.dataset.at)); }, 500);
  cleanups.push(() => clearInterval(timer));
  cleanups.push(select(() => currentKey(), (now) => { if (now !== key) close(); }, { now: false }));
  // An addition added, cut or described elsewhere changes what the foot of its answer says.
  cleanups.push(select((s) => s.view?.fingerprint, () => paint(), { now: false }));
}

/** The top bar button, shown while a feature is open. `cleanups` takes what has to stop when the bar goes. */
export function askButton(cleanups) {
  registerCapabilitiesWeb();
  const toggle = () => (panel && panel.key === currentKey() ? panel.close() : open());
  const btn = h('button.btn.sm.quiet.ak-btn', {
    type: 'button', hidden: true, onclick: toggle,
    title: `Ask about this feature (/ or ${modKey()} K)`, attrs: { 'aria-haspopup': 'dialog', 'aria-label': 'Ask about this feature' },
  }, icon('agent'), h('span', 'Ask'), h('kbd', '/'));
  let bound = [];
  const unbind = () => bound.splice(0).forEach((fn) => fn());
  cleanups.push(select(() => currentKey(), (key) => {
    btn.hidden = !key;
    unbind();
    if (!key) return;
    thread(key); // picks up a question that was running before a reload
    bound = [keys('/', () => open()), keys('mod+k', toggle, { inFields: true })];
  }));
  cleanups.push(unbind);
  cleanups.push(() => { if (!currentKey()) panel?.close(); });
  return btn;
}
