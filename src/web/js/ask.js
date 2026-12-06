// Ask: a question about the thing on screen, answered by an agent. Not a chat. Each step says what is on screen (a
// fact, a decision, an option, a Given, or the step itself); Ask opens on that thing, offers the questions worth
// asking about it, and shows only the answers about it. Each answer stands on its own. The agent is the owner's
// agent for help, or the project's, with a switcher beside the question. It never changes the record's decisions;
// the run's cost is noted like any run's.
//
// PL-184: on the concepts canvas Ask is about the concept on screen, and can change it as well as answer about it:
// "Change it" sends the words as a change (src/server/concept-change.js). The canvas marks what it works on and
// reloads when it lands; the panel shows the run like an answer.
// PL-202: the change's entry offers Undo for as long as the server can still undo it (concepts/undo.js, the same
// Undo as the canvas's toast), and a latest change this visit did not make has an entry of its own.

import * as C from '/core/capabilities.js';
import { conceptOf } from '/core/concept.js';
import * as R from '/core/record.js';
import { formatOptionSize, isAgentTime } from '/core/sizing.js';
import { featureTargets, projectTargets } from '/core/targets.js';
import { api, jobId, request } from './api.js';
import { agentPicker, agentWords } from './assist/agent.js';
import { canUndo, lastChange, showingUndo, undoChange, wasUndone, watchUndo } from './concepts/undo.js';
import { questionsFor } from './assist/questions.js';
import { keepProposal, registerCapabilitiesWeb, reviewAddition } from './capabilities.js';
import { disclosure } from './controls.js';
import { segmented } from './settings/parts.js';
import { getState, select, subscribe } from './state.js';
import { lookedAs, lookup, providerName } from './steps/common.js';
import { clear, clock, dialog, footingTag, h, icon, keys, modKey, plural, prose, spinner, toast } from './ui.js';

const TYPED = 2000;
const STORE = 'playout.ask.';
const STEP = { brief: 'Brief', research: 'Research', decide: 'Decide', scope: 'Scope', layout: 'Layout', spec: 'Spec', backlog: 'Backlog' };
const KIND = { feature: 'Feature', step: 'Step', fact: 'Fact', decision: 'Decision', option: 'Option', given: 'Given', line: 'Settled by convention', concept: 'Concept' };

const threads = new Map(); // "project/feature" → every question of this visit, each with what it was about
let panel = null;          // { key, about, el, paint, close, input }
let shown = null;          // what the step on screen says is in front of the person
let picked;                // the agent picked for the questions of this visit; undefined: the default
let mode = 'change';       // on a concept: 'change' sends a change, 'ask' a question (PL-184); only the owner changes

const currentKey = () => {
  const { project, feature } = getState();
  return project && feature ? `${project.id}/${feature.id}` : null;
};
const aboutKey = (about) => `${about.kind}:${about.ref ?? ''}`;

/** What the step on screen shows, when it said nothing more precise: the step itself. */
function stepAbout() {
  const step = /\/f\/[^/]+\/([a-z]+)/.exec(location.pathname)?.[1];
  const title = getState().feature?.record?.title ?? 'this feature';
  return STEP[step] ? { kind: 'step', ref: step, label: `${STEP[step]} for ${title}` } : { kind: 'feature', ref: '', label: title };
}
const onScreen = () => shown ?? stepAbout();

/**
 * A step says what is on screen, so Ask opens on it: { kind, ref, label, detail? } or null.
 * kind: fact, decision, option, given, line, step or feature. `label` names it; `detail` is its words.
 */
export function setAskSubject(about) {
  shown = about ? { kind: about.kind, ref: about.ref ?? '', label: about.label, ...(about.detail ? { detail: about.detail } : {}), ...(about.el ? { el: about.el } : {}) } : null;
  panel?.onScreen?.();
}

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
  try { sessionStorage.setItem(STORE + key, JSON.stringify(thread(key).slice(-30))); } catch { /* storage full or off: the visit still has it */ }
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
  if (looked.wanted) return `Answered from memory. This route uses ${providerName({ id: looked.provider })}, which has no web research mode here.`;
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
  // The tracked copy of a job carries no result; the next look at the server brings it. A change has no answer.
  if (job.state === 'done' && !entry.change && typeof job.result?.answer !== 'string') return;
  entry.ended = Date.now();
  entry.state = job.state;
  if (job.state === 'done') Object.assign(entry, { result: job.result, looked: lookedFrom(entry, job) });
  if (job.state === 'done' && job.result?.proposal && !entry.proposal) keep(key, entry);
  if (job.state === 'failed') entry.error = job.error ?? job.result?.errors?.at(-1) ?? 'The run failed without saying why.';
  changed(key);
  const here = panel?.key === key && aboutKey(panel.about) === aboutKey(entry.about ?? stepAbout());
  if (entry.state === 'done' && !entry.change && !here && currentKey() === key) {
    toast(`Your question about ${entry.about?.label ?? 'this feature'} has an answer.`, { action: { label: 'Show', on: () => open(entry.about) }, ms: 6000 });
  }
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
      if (job.state === 'done' && !entry.change && typeof job.result?.answer !== 'string') Object.assign(job, { state: 'failed', error: 'The run ended without an answer.' });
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

const owner = () => getState().me?.owner !== false;
/** The agent a question runs on: the one picked this visit, else the owner's agent for help, else the project's (null). */
const agentNow = () => (picked !== undefined ? picked : getState().me?.agent ?? null);

function askLookup(agent) {
  const s = getState();
  const settings = s.project?.settings;
  const concept = conceptOf(s.feature?.record);
  return lookup({ ...settings,
    research: concept ? (concept.market ? 'web' : 'recall') : settings?.research,
    routing: agent?.provider ? { ...settings?.routing, ask: agent } : settings?.routing,
  }, 'ask');
}

/** A change to the concept Ask is about: the canvas marks what it touches and reloads when it lands. */
async function sendChange(key, change, about) {
  const list = thread(key);
  const el = onScreen().kind === 'concept' && onScreen().ref === about.ref ? onScreen().el : undefined;
  const entry = { q: change, about, at: Date.now(), state: 'sending', change: true };
  list.push(entry);
  changed(key);
  try {
    const [p, f] = key.split('/');
    const reply = await request('POST', `/api/projects/${encodeURIComponent(p)}/features/${encodeURIComponent(f)}/concepts/${encodeURIComponent(about.ref)}/change`, { change, ...(el ? { el } : {}) });
    const els = reply.job?.request?.els ?? [];
    // PL-408: a retry after a failed demo rebuild keeps the screens the last try checked and rebuilds only the demo.
    const line = reply.job?.request?.demoOnly ? `Rebuilding only the demo of ${about.label}: its changed screens were checked by the last try`
      : `Reworking ${about.label}${els.length ? `: ${els.join(', ')}` : ''}`;
    Object.assign(entry, { state: 'running', job: jobId(reply), line });
    follow(key, entry);
  } catch (error) {
    Object.assign(entry, { state: 'refused', error: error.message });
    if (panel?.key === key && !panel.input.value) panel.input.value = change;
  }
  changed(key);
}

async function send(key, question, about) {
  const list = thread(key);
  const agent = owner() ? agentNow() : undefined;
  const entry = { q: question, about, at: Date.now(), state: 'sending', looked: askLookup(agent), ...(agent ? { agent } : {}) };
  list.push(entry);
  changed(key);
  try {
    const [p, f] = key.split('/');
    const reply = await api.ask(p, f, question, { about, ...(owner() ? { agent } : {}) });
    Object.assign(entry, { state: 'running', job: jobId(reply) });
    follow(key, entry);
  } catch (error) {
    Object.assign(entry, { state: 'refused', error: error.message });
    if (panel?.key === key && !panel.input.value) panel.input.value = question;
  }
  changed(key);
}

// ---------- the questions worth asking about each kind of thing ----------

function smallest() {
  const { project, kits, view } = getState();
  const settings = project?.settings;
  // The open feature's own devices: a question is never suggested for one it leaves out.
  const shipped = view?.record && projectTargets(settings).length ? featureTargets(view.record, settings, R.effects) : projectTargets(settings);
  const target = shipped.at(-1);
  const device = kits?.devices?.find((d) => d.id === target?.id);
  const state = device?.states.find((s) => s.id === target?.states?.at(-1));
  return device ? `${device.name}${state && device.states.length > 1 ? `, ${state.label.toLowerCase()}` : ''}` : 'the smallest screen';
}

// ---------- one answer ----------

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
      // kept on the answer itself, so it stays open while the card repaints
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
  const n = R.sliceNumber(record);
  const state = active
    ? (missing ? `In slice ${n}. ${missing === 1 ? 'One outcome needs' : `${missing} outcomes need`} describing.` : `In slice ${n}.`)
    : other ? `An earlier answer about this is already in slice ${n}.` : 'Not in the slice. Nothing was added.';
  return h('div.ak-rev', h('p', state),
    h('button.btn.sm', { type: 'button', data: { k: `ak-review-${entry.at}` }, onclick: () => reviewAddition(proposal.id) }, active ? 'Review the addition' : 'Review addition'));
}

/** Answers kept on the feature that this visit does not have: they survive a reload, and are about the feature. */
function keptEntries(list) {
  const record = getState().feature?.record;
  if (!record) return [];
  const known = new Set(list.map((e) => e.proposal).filter(Boolean));
  return R.askProposals(record).filter((p) => !known.has(p.id)).map((p) => ({
    q: p.question || 'Earlier question', at: Date.parse(p.createdAt) || 0, state: 'done', proposal: p.id, kept: true,
    result: { answer: p.answer || 'An earlier answer.', footing: p.footing ?? 'assumed', sources: p.sources ?? [], per_target: [], adds: [], notes: [], proposal: true },
  }));
}

/**
 * The latest change to a concept when this visit has no entry for it (made in another tab, or before the visit's
 * entries were cleared): its words and its Undo stay reachable from Ask until another change lands (PL-202).
 */
function lastChangeEntry(key, about, list) {
  const [p, f] = key.split('/');
  const last = owner() ? lastChange(p, f, about.ref) : null;
  if (!last || list.some((e) => e.change && e.state === 'done' && e.job === last.job)) return [];
  return [{ q: last.change || `The last change to ${about.label}`, about, at: Date.parse(last.at) || 0, state: 'done', change: true, job: last.job, kept: true }];
}

/** A change that landed: what it did, and Undo while it is still the latest change (the same Undo as the toast's). */
function changedView(key, entry) {
  const [p, f] = key.split('/');
  const n = entry.about?.ref;
  const name = entry.about?.label ?? 'The concept';
  if (wasUndone(entry.job)) return h('p.ak-changed', icon('replay'), `Undone. ${name} is back as it was.`);
  return h('p.ak-changed', icon('ok'), h('span', `${name} is updated on the canvas.`),
    owner() && canUndo(p, f, n, entry.job) ? h('button.btn.sm', {
      type: 'button', data: { k: `ak-undo-${entry.at}` }, title: 'Put back the concept as it was before this change',
      // Marked busy, not disabled: a disabled button drops focus to the page, and Ask keeps it (paint).
      onclick: (e) => {
        if (e.currentTarget.getAttribute('aria-disabled') === 'true') return;
        e.currentTarget.setAttribute('aria-disabled', 'true');
        undoChange(p, f, n, entry.job, name);
      },
    }, 'Undo') : null);
}

function entryView(key, entry, { folded, onUnfold }) {
  const agentLine = entry.agent ? h('small.ak-by', icon('agent'), agentWords(entry.agent, getState().providers)) : null;
  if (folded) {
    return h('button.ak-fold', { type: 'button', data: { k: `ak-fold-${entry.at}` }, onclick: onUnfold },
      h('span', entry.q), h('small', entry.change
        ? (entry.state === 'done' ? (wasUndone(entry.job) ? 'Undone' : 'Changed') : entry.state === 'running' ? 'Changing' : 'Not changed')
        : (entry.state === 'done' ? 'Answered' : entry.state === 'running' ? 'Answering' : 'No answer')));
  }
  const again = () => h('button.btn.sm', { type: 'button', onclick: () => (entry.change ? sendChange : send)(key, entry.q, entry.about ?? panel.about) }, entry.change ? 'Try again' : 'Ask again');
  let body;
  if (entry.state === 'done' && entry.change) body = changedView(key, entry);
  else if (entry.state === 'done') body = answerView(key, entry);
  else if (entry.state === 'sending') body = h('p.ak-wait', spinner(), 'Sending');
  else if (entry.state === 'running') {
    body = h('div.ak-run',
      h('p.ak-wait', spinner(), h('span', entry.line ?? 'An agent is reading the product files, the brief and research')),
      h('div.ak-run-f', h('span.ak-clock', { data: { at: entry.at } }, clock(Date.now() - entry.at)),
        h('button.btn.sm', {
          type: 'button', data: { k: 'ak-stop' },
          onclick: async (e) => { e.currentTarget.disabled = true; try { await api.stopJob(entry.job); } catch (error) { toast(error.message, { quiet: true }); } },
        }, icon('stop'), 'Stop')));
  } else if (entry.state === 'stopped') body = h('div.ak-bad', h('p', entry.change ? 'Stopped. The concept is as it was.' : 'Stopped. There is no answer.'), again());
  else body = h('div.ak-bad', { attrs: { role: 'alert' } }, h('p', h('b', entry.state === 'refused' ? (entry.change ? 'Not sent. ' : 'Not asked. ') : (entry.change ? '' : 'No answer. ')), entry.error), again());
  return h('article.ak-e', h('h3', entry.q), agentLine, body);
}

// ---------- the card ----------

/** Where the card sits: beside what opened it, or under the top bar; a sheet from the bottom on a phone. */
function place(el, anchor) {
  const vw = innerWidth, vh = innerHeight;
  el.classList.toggle('sheet', vw < 700);
  if (vw < 700) { el.style.left = el.style.top = el.style.right = el.style.bottom = ''; return; }
  const r = anchor?.getBoundingClientRect?.();
  const w = el.offsetWidth;
  const inRight = anchor?.closest?.('.right');
  if (r && inRight && r.left - w - 14 > 8) {
    el.style.left = `${Math.round(r.left - w - 14)}px`;
    el.style.right = 'auto';
  } else {
    el.style.left = 'auto';
    el.style.right = '8px';
  }
}

function open(about = onScreen(), anchor = null) {
  const key = currentKey();
  if (!key) return;
  if (panel?.key === key && aboutKey(panel.about) === aboutKey(about)) return panel.input.focus();
  panel?.close({ quiet: true });
  const before = document.activeElement;
  const { project, feature, view } = getState();
  if (!view?.has.ground && about.kind !== 'concept') {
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
  const unfolded = new Set();

  const now = h('div.ak-now');
  const log = h('div.ak-log', { attrs: { 'aria-live': 'polite' } });
  const qs = h('div.ak-qs');
  const input = h('textarea.ta.ak-q', { attrs: { rows: 2, maxlength: TYPED, 'aria-label': 'Your question', placeholder: 'Or ask your own about this' } });
  // Enter sends, Shift+Enter starts a new line; the button inside the field says what it does by its label.
  const go = h('button.send', { type: 'button', title: 'Ask', attrs: { 'aria-label': 'Ask' }, onclick: () => submit() }, icon('arrow-up'));
  const agentHost = h('div.ak-agent');
  const modeHost = h('div.ak-mode');
  const head = h('header.ak-h',
    h('div.ak-what', h('small', 'Ask about'), h('b'), h('p.ak-detail')),
    h('button.icon-btn', { type: 'button', attrs: { 'aria-label': 'Close' }, onclick: () => close() }, icon('x')));
  const el = h('aside.ak', { attrs: { role: 'dialog', 'aria-label': 'Ask about this' } },
    head, now,
    h('div.ak-body', modeHost, qs, h('div.ak-c.compose', input, go), agentHost, log));

  function paintHead() {
    const a = panel.about;
    el.setAttribute('aria-label', `Ask about ${a.label}`);
    head.querySelector('.ak-what small').textContent = `Ask about this ${KIND[a.kind]?.toLowerCase() ?? 'feature'}`;
    head.querySelector('.ak-what b').textContent = a.label;
    const detail = head.querySelector('.ak-detail');
    detail.textContent = a.detail ?? '';
    detail.hidden = !a.detail;
    clear(qs, questionsFor(a, smallest()).map((q, i) => h('button.ak-s', { type: 'button', style: { '--i': i }, onclick: () => submit(q, 'ask') }, h('span', q), icon('arrow'))));
    paintMode();
  }

  /** On a concept, Ask can change it or ask about it; the words, the button and the agent line follow the choice. */
  function paintMode() {
    const concept = panel.about.kind === 'concept' && owner(); // a share-link visitor only asks
    const changing = concept && mode === 'change';
    modeHost.hidden = !concept;
    clear(modeHost, concept ? segmented('ak-mode', 'What to do', [{ id: 'change', name: 'Change it' }, { id: 'ask', name: 'Ask a question' }], mode, (id) => { mode = id; paintMode(); input.focus({ preventScroll: true }); }) : null);
    qs.hidden = changing;
    agentHost.hidden = changing;
    go.title = changing ? 'Change' : 'Ask';
    go.setAttribute('aria-label', go.title);
    input.placeholder = changing ? `Say what to change in ${panel.about.label}, like “make today’s balance bigger”` : 'Or ask your own about this';
    input.setAttribute('aria-label', changing ? 'The change' : 'Your question');
  }

  function paintAgent() {
    const notice = h('span');
    const noticeText = ' Web search is on: the agent writes search queries from your question, the brief and the project files.';
    const paintNotice = () => { notice.textContent = askLookup(agentNow()).web ? noticeText : ''; };
    if (!owner()) {
      clear(agentHost, h('p.ak-small', 'Runs on the owner’s subscription. ', askLookup(null).wanted ? 'The owner enabled web search for agents that support it. Queries can use your question, the brief and the project files.' : ''));
      return;
    }
    const route = getState().project?.settings?.routing;
    const ask = { ...route?.default, ...route?.ask };
    const picker = agentPicker({
      key: 'ak-agent', label: 'Agent for this question', providers: getState().providers, value: agentNow(),
      inherit: { label: 'Project setting', hint: ask.provider ? agentWords(ask, getState().providers) : 'Ask in Agents and models' },
      onPick: (next) => { picked = next; paintNotice(); }, cls: 'sm',
    });
    paintNotice();
    clear(agentHost, picker, h('p.ak-small', 'Runs on your own subscription. ', notice));
  }

  /** When what is on screen changes, the card says so and offers to ask about that instead. */
  function paintNow() {
    const here = onScreen();
    const other = aboutKey(here) !== aboutKey(panel.about);
    clear(now, other ? [h('span', h('small', 'On screen now'), h('b', here.label)), h('button.btn.sm', { type: 'button', data: { k: 'ak-switch' }, onclick: () => retarget(here) }, 'Ask about this instead')] : null);
    now.hidden = !other;
  }

  function retarget(about) {
    panel.about = about;
    unfolded.clear();
    paintHead(); paintNow(); paint();
    input.focus({ preventScroll: true });
  }

  const busy = () => thread(key).some((e) => e.state === 'running' || e.state === 'sending');
  function submit(text, as = panel.about.kind === 'concept' && owner() ? mode : 'ask') {
    const question = (text ?? input.value).trim();
    if (!question) return input.focus();
    if (busy()) return toast('One question at a time. Wait for the answer, or stop it.', { quiet: true });
    if (text === undefined) input.value = '';
    unfolded.clear();
    (as === 'change' ? sendChange : send)(key, question, panel.about);
    input.focus({ preventScroll: true });
  }

  let count = -1;
  function paint() {
    let mine = thread(key).filter((e) => aboutKey(e.about ?? stepAbout()) === aboutKey(panel.about));
    const concept = panel.about.kind === 'concept';
    if (concept) mine = [...mine, ...lastChangeEntry(key, panel.about, mine)].sort((a, b) => a.at - b.at);
    const kept = ['step', 'feature'].includes(panel.about.kind) ? keptEntries(thread(key)) : [];
    const list = [...kept, ...mine].reverse(); // newest first: each answer stands on its own
    const had = log.contains(document.activeElement) ? document.activeElement : null;
    const heading = concept ? 'Changes and questions' : 'Asked about this'; // a concept's log has changes too (PL-202)
    clear(log, list.length
      ? [h('div.ak-lh', list.length === 1 ? heading : `${heading} (${list.length})`),
        ...list.map((entry, i) => entryView(key, entry, { folded: i > 0 && !unfolded.has(entry.at), onUnfold: () => { unfolded.add(entry.at); paint(); } }))]
      : null);
    // The toast leaves Undo to Ask while this panel shows it (PL-202: one Undo on screen).
    const [p, f] = key.split('/');
    showingUndo(p, f, concept && log.querySelector('[data-k^="ak-undo-"]') ? panel.about.ref : null);
    if (list.length !== count && count >= 0) log.querySelector('.ak-e')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    count = list.length;
    go.disabled = busy();
    if (had && !log.contains(document.activeElement)) {
      const same = had.dataset.k ? log.querySelector(`[data-k="${CSS.escape(had.dataset.k)}"]`) : null;
      (same ?? input).focus({ preventScroll: true });
    }
  }

  function close({ quiet = false } = {}) {
    if (panel?.el !== el) return;
    panel = null;
    cleanups.forEach((fn) => fn());
    const inside = el.contains(document.activeElement);
    el.classList.add('out');
    el.inert = true;
    setTimeout(() => el.remove(), 260);
    if (inside && !quiet) before?.focus?.({ preventScroll: true });
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.querySelector('.agp-pop')) { e.preventDefault(); e.stopPropagation(); close(); }
  });

  panel = { key, about, el, input, paint, close, onScreen: () => paintNow() };
  document.body.append(el);
  paintHead(); paintNow(); paintAgent(); paint();
  place(el, anchor);
  input.focus({ preventScroll: true });
  cleanups.push(keys('Escape', () => { if (!document.querySelector('.agp-pop')) close(); }));
  const onResize = () => place(el, anchor?.isConnected ? anchor : null);
  window.addEventListener('resize', onResize);
  cleanups.push(() => window.removeEventListener('resize', onResize));
  const timer = setInterval(() => { for (const c of log.querySelectorAll('.ak-clock')) c.textContent = clock(Date.now() - Number(c.dataset.at)); }, 500);
  cleanups.push(() => clearInterval(timer));
  cleanups.push(select(() => currentKey(), (k) => { if (k !== key) close(); }, { now: false }));
  // An addition added, cut or described elsewhere changes what the foot of its answer says.
  cleanups.push(select((s) => s.view?.fingerprint, () => paint(), { now: false }));
  cleanups.push(select((s) => [s.providers, s.me?.agent], () => paintAgent(), { now: false }));
  // What can be undone changed (a change landed, an Undo here or in the toast): the entries' Undo follows (PL-202).
  cleanups.push(watchUndo(({ p, f }) => { if (key === `${p}/${f}`) paint(); }));
  cleanups.push(() => showingUndo());
}

/** Opens Ask on a thing, beside the element that asked. For a step's own "Ask about this" button. */
export function askAbout(about, anchor = null) {
  open(about ? { kind: about.kind, ref: about.ref ?? '', label: about.label, ...(about.detail ? { detail: about.detail } : {}) } : onScreen(), anchor);
}

/** A quiet button that asks about one thing, for the pane that shows it. */
export function askHere(about, text = 'Ask about this') {
  const btn = h('button.btn.sm.quiet.ak-here', { type: 'button', title: `Ask an agent about this (/)`, onclick: () => askAbout(about, btn) }, icon('agent'), h('span', text));
  return btn;
}

/** The top bar button, shown while a feature is open. `cleanups` takes what has to stop when the bar goes. */
export function askButton(cleanups) {
  registerCapabilitiesWeb();
  const toggle = () => (panel && panel.key === currentKey() ? panel.close() : open(onScreen(), btn));
  const btn = h('button.btn.sm.quiet.ak-btn', {
    type: 'button', hidden: true, onclick: toggle,
    title: `Ask about what is on screen (/ or ${modKey()} K)`, attrs: { 'aria-haspopup': 'dialog', 'aria-label': 'Ask about what is on screen' },
  }, icon('agent'), h('span', 'Ask'), h('kbd', '/'));
  let bound = [];
  const unbind = () => bound.splice(0).forEach((fn) => fn());
  cleanups.push(select(() => currentKey(), (key) => {
    btn.hidden = !key;
    unbind();
    if (!key) { shown = null; return; }
    thread(key); // picks up a question that was running before a reload
    bound = [keys('/', () => open(onScreen(), btn)), keys('mod+k', toggle, { inFields: true })];
  }));
  cleanups.push(unbind);
  cleanups.push(() => { if (!currentKey()) panel?.close(); });
  return btn;
}
