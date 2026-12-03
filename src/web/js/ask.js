// The ask box: a question about the open feature, answered by an agent. It never changes the record's
// decisions; the run's cost is noted like any run's.

import * as R from '/core/record.js';
import { api, jobId } from './api.js';
import { getState, select, subscribe } from './state.js';
import { clear, clock, footingTag, h, icon, keys, modKey, plural, prose, toast } from './ui.js';

const MAX = 4000; // the server's limit on a question, with what we send along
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

function keep(key) {
  try { sessionStorage.setItem(STORE + key, JSON.stringify(thread(key).slice(-20))); } catch { /* storage full or off: the visit still has it */ }
}

const changed = (key) => { keep(key); if (panel?.key === key) panel.paint(); };

// ---------- what goes with the question ----------

// The ask stage is given the product files, the brief, research and the targets, not the choices made
// since. A short list of them goes with the question.
function decided(record, settings) {
  const lines = [];
  if (settings?.allowance?.n) lines.push(`- Allowance: ${settings.allowance.n} ${settings.unit ?? 'days'} a slice`);
  for (const fact of R.allFacts(record)) {
    const given = record.facts?.[fact.id];
    if (!given) continue;
    lines.push(`- ${fact.q} ${fact.answers.find((a) => a.id === given.answer)?.label ?? given.answer}${given.state === 'confirmed' ? '' : ' (not confirmed)'}`);
  }
  for (const d of R.path(record)) {
    const option = d.options.find((o) => o.id === record.choices[d.id]?.option);
    if (!option) { lines.push(`- ${d.title}: not chosen yet`); continue; }
    const later = R.sliceOf(record, d.id) > 1;
    lines.push(`- ${d.title}: ${option.name}${later ? ' (a later slice)' : record.thin?.[d.id] ? ' (thin version)' : ''}`);
  }
  return lines;
}

function withRecord(question) {
  const { feature, project } = getState();
  let lines = [];
  try { lines = decided(feature.record, project.settings); } catch { lines = []; }
  if (!lines.length) return question;
  let text = `${question}\n\nWhat this feature has settled so far (sent along by the app):`;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].length > 220 ? `${lines[i].slice(0, 217)}...` : lines[i];
    const rest = `\n- ${lines.length - i} more left out`;
    if (text.length + line.length + 1 + rest.length > MAX) return `${text}${rest}`;
    text += `\n${line}`;
  }
  return text;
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
  if (job.state === 'done') entry.result = job.result;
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
  const entry = { q: question, at: Date.now(), state: 'sending' };
  list.push(entry);
  changed(key);
  try {
    const [p, f] = key.split('/');
    const reply = await api.ask(p, f, withRecord(question));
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

function answerView(result) {
  const unit = getState().project?.settings?.unit ?? 'days';
  const targets = result.per_target ?? [];
  return [
    h('div.ak-answer', prose(result.answer)),
    h('p.ak-foot', footingTag(result.footing), h('span', result.footing === 'read' ? 'From sources named below.' : result.footing === 'stated' ? 'From what a person wrote.' : 'Not confirmed by anything that was read.')),
    targets.length ? h('details.ak-more', h('summary', `On each target (${targets.length})`),
      targets.map((t) => h('div.ak-t',
        h('b', t.name || t.target, t.exists ? null : h('i.tag', 'no equivalent')),
        h('dl', [['Shows', t.shows], ['Taps', t.taps], ['Updates', t.updates], ['Needs', (t.needs ?? []).join(', ')]]
          .filter(([, v]) => v).map(([k, v]) => [h('dt', k), h('dd', v)]))))) : null,
    result.adds?.length ? h('div.ak-adds', h('b', `It would add ${plural(result.adds.length, 'piece')} of work. Nothing was added.`),
      result.adds.map((a) => h('div.ak-add', h('span', h('strong', a.title), h('em', a.why)),
        a.cost ? h('span.ak-cost', { title: a.cost.basis ?? '' }, `${a.cost.n} ${a.cost.n === 1 ? unit.replace(/s$/, '') : unit}`, a.cost.lo != null ? h('small', `${a.cost.lo} to ${a.cost.hi}`) : null) : null))) : null,
    result.sources?.length ? h('p.ak-src', 'Sources: ', result.sources.map((s) => (s.ref ? `${s.title} (${s.ref})` : s.title)).join('; ')) : null,
    result.notes?.length ? h('ul.ak-notes', result.notes.map((n) => h('li', n))) : null,
  ];
}

function entryView(key, entry) {
  const again = () => h('button.btn.sm', { type: 'button', onclick: () => send(key, entry.q) }, 'Ask again');
  let body;
  if (entry.state === 'done') body = answerView(entry.result);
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
  const { feature, me } = getState();
  const cleanups = [];

  const log = h('div.ak-log', { attrs: { 'aria-live': 'polite' } });
  const input = h('textarea.ta.ak-q', { attrs: { rows: 2, maxlength: TYPED, 'aria-label': 'Your question', placeholder: 'Ask about this feature' } });
  const go = h('button.btn.pri.sm', { type: 'button', onclick: () => submit() }, 'Ask', h('kbd', 'Enter'));
  const hint = h('p.ak-small', me?.owner === false
    ? 'Runs an agent on the owner’s subscription. Nothing in the feature changes.'
    : 'Runs an agent on your own subscription. Nothing in the feature changes.');
  const el = h('aside.ak', { attrs: { role: 'dialog', 'aria-label': 'Ask about this feature' } },
    h('header.ak-h', h('div', h('b', 'Ask'), h('span', { title: feature.record.title }, feature.record.title)),
      h('button.icon-btn', { type: 'button', attrs: { 'aria-label': 'Close' }, onclick: () => close() }, icon('x'))),
    log,
    h('footer.ak-f', h('div.ak-c', input, go), hint));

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
    const list = thread(key);
    const had = log.contains(document.activeElement);
    const open_ = [...log.querySelectorAll('.ak-e')].map((e) => e.querySelector('details')?.open);
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    clear(log, list.length
      ? list.map((entry) => entryView(key, entry))
      : h('div.ak-none', h('p', 'Ask what this feature does on a target, what an addition would cost, or what has been assumed.'),
        suggestions().map((s) => h('button.ak-s', { type: 'button', onclick: () => submit(s) }, icon('arrow'), h('span', s)))));
    log.querySelectorAll('.ak-e').forEach((e, i) => { const d = e.querySelector('details'); if (d && open_[i]) d.open = true; });
    // A new question or a new answer is brought into view from its top.
    const last = log.querySelector('.ak-e:last-child');
    if (last && (list.length !== count || atEnd)) log.scrollTop = Math.min(log.scrollHeight, last.offsetTop - 12);
    count = list.length;
    go.disabled = busy();
    if (had && !log.contains(document.activeElement)) input.focus({ preventScroll: true });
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
}

/** The top bar button, shown while a feature is open. `cleanups` takes what has to stop when the bar goes. */
export function askButton(cleanups) {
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
