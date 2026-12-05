// Changing a drawing by comment, in the browser: send a comment to an agent, add it to the spec, and the thread of
// each in the drawer. The agent's progress shows on the pin, in the thread and beside the Comment button.

import { notesOf, placeWords, requestsOf } from '/core/layout-notes.js';
import { ApiError, request } from '../api.js';
import { pathWarning } from '../path-warn.js';
import { clear, h, relTime, seatName, toast } from '../ui.js';

const REQ = 'req:';
const NOTE = 'note:';
export const isAsk = (id) => typeof id === 'string' && (id.startsWith(REQ) || id.startsWith(NOTE));

/** Requests and notes as pins take them, beside the record's comments. A request answered by a note is the note. */
export function layoutThreads(record) {
  const asks = requestsOf(record).filter((r) => r.state !== 'noted').map((r) => ({
    ...r, id: `${REQ}${r.id}`, kind: 'request', author: r.by, replies: [],
  }));
  const notes = notesOf(record).map((n) => ({ ...n, id: `${NOTE}${n.id}`, kind: 'note', state: 'note', author: n.by, replies: [],
    reply: n.request ? 'The drawing cannot show it, so it was added to the spec.' : '' }));
  return [...record.comments, ...asks, ...notes];
}

export const busyAsks = (record) => requestsOf(record).filter((r) => r.state === 'working' || r.state === 'waiting');

const url = (s, path) => `/api/projects/${encodeURIComponent(s.project.id)}/features/${encodeURIComponent(s.feature.id)}/${path}`;

/** Sends one comment, or measured issues, to an agent. Resolves to the pin id of the first request, or null. */
export async function sendToAgent(ctx, body) {
  const s = ctx.state.get();
  try {
    const reply = await request('POST', url(s, 'redraw'), body);
    await ctx.actions.refreshFeature();
    if (reply.queued) toast('The agent takes it next, after what it is doing now.', { quiet: true });
    return reply.requests?.length ? `${REQ}${reply.requests[0]}` : `${REQ}?`;
  } catch (error) {
    toast(error.message, { quiet: error instanceof ApiError && error.refused });
    return null;
  }
}

/** "Add to the spec": a note in the person's words. Resolves to its pin id, or null. */
export async function addToSpec(ctx, { on, pin, text }) {
  const record = await ctx.actions.applyOp('addNote', { on, pin, text });
  return record ? `${NOTE}${record.notes.at(-1).id}` : null;
}

/** The ways a comment on a drawing can go, for the comment box. */
export function layoutModes(ctx) {
  const modes = [
    { label: 'Add to spec', title: 'Keep it as a note in the spec, for the agent that builds this. Nothing is redrawn.', enter: 'sends it to the agent',
      run: (c) => addToSpec(ctx, c) },
    { label: 'Send to agent', title: 'An agent changes the drawing. If a drawing cannot show it, it goes into the spec.', enter: 'sends it to the agent',
      run: (c) => sendToAgent(ctx, { on: c.on, pin: c.pin, text: c.text }) },
  ];
  modes.hint = 'An agent changes the drawing. What a drawing cannot show, like motion, it adds to the spec.';
  return modes;
}

/** The line the agent is on now, while a redraw runs. */
export function agentLine(job) {
  return job?.state === 'running' && job.stage === 'redraw' ? (job.line && job.line !== 'Starting' ? job.line : 'Reading the drawing') : null;
}

const STATE_WORDS = {
  waiting: 'Waiting its turn', working: 'The agent is working on it', drawn: 'Changed', failed: 'Not finished',
};

/** The sections of a request's or a note's thread, for the drawer. Null when it is gone. */
export function askSections(ctx, pinId, { close }) {
  const s = ctx.state.get();
  const record = s.view.record;
  if (pinId.startsWith(NOTE)) {
    const note = notesOf(record).find((n) => n.id === pinId.slice(NOTE.length));
    return note ? noteSections(ctx, record, note, { close }) : null;
  }
  const ask = requestsOf(record).find((r) => r.id === pinId.slice(REQ.length));
  if (!ask) return null;
  if (ask.state === 'noted') {
    const note = notesOf(record).find((n) => n.id === ask.note);
    return note ? noteSections(ctx, record, note, { close }) : null;
  }
  const line = ask.state === 'working' ? agentLine(s.job) : null;
  const op = async (name, done) => { if (await ctx.actions.applyOp(name, ask.id)) done?.(); };
  const status = h(`div.lr-status.${ask.state}`, { attrs: { role: 'status' } },
    ask.state === 'working' || ask.state === 'waiting' ? h('i.job-dot') : null,
    h('b', STATE_WORDS[ask.state]),
    line ? h('span.mono', line) : null);
  const acts = ask.state === 'failed' ? [h('button.btn.sm', { type: 'button', onclick: () => op('dropRequest', close) }, 'Remove'),
    h('button.btn.sm.pri', { type: 'button', onclick: async () => { if (await ctx.actions.applyOp('askAgain', ask.id)) sendToAgent(ctx, {}); } }, 'Send again')]
    : ask.state === 'waiting' ? [h('button.btn.sm', { type: 'button', onclick: () => op('dropRequest', close) }, 'Take it back')]
      : ask.state === 'drawn' ? [h('button.btn.sm', { type: 'button', onclick: () => op('dropRequest', close), title: 'Take the pin off the drawing. The change stays.' }, 'Clear the pin')] : [];
  return [
    h('div.sec',
      h('div.sec-k', h('span', 'Sent to the agent')),
      h('h3', ask.pin?.label ?? placeWords(record, ask)),
      h('p', `On ${placeWords(record, ask)}`),
      h('div.dc-msg', h('p', ask.text), h('small', `${ask.by}, ${seatName(ask.seat).toLowerCase()}, ${relTime(ask.at)}`))),
    h('div.sec', { style: { '--d': 1 } },
      status,
      ask.reply ? h('div.dc-msg.lr-reply', h('p', ask.reply), h('small', `The agent, ${relTime(ask.answered)}`)) : null,
      acts.length ? h('div.lr-acts', acts) : null),
  ];
}

function noteSections(ctx, record, note, { close }) {
  const text = h('textarea.ta', { value: note.text, attrs: { rows: 3, 'aria-label': 'The note' } });
  const save = h('button.btn.sm.pri', { type: 'button', disabled: true, onclick: async () => { if (await ctx.actions.applyOp('editNote', note.id, text.value)) toast('Saved.', { quiet: true }); } }, 'Save');
  text.addEventListener('input', () => { save.disabled = !text.value.trim() || text.value.trim() === note.text; });
  const part = note.pin?.part ? record.stage.layout?.parts.find((p) => p.id === note.pin.part)?.name : null;
  const answer = note.request ? requestsOf(record).find((r) => r.id === note.request) : null;
  return [
    h('div.sec',
      h('div.sec-k', h('span', 'In the spec')),
      h('h3', note.pin?.label ?? placeWords(record, note)),
      h('p', note.request ? 'The agent could not show this in a drawing, so it was added to the spec in these words.' : 'Added to the spec in these words.'),
      h('div.dc-msg', h('p', note.text), h('small', `${note.by}, ${seatName(note.seat).toLowerCase()}, ${relTime(note.at)}`)),
      answer?.reply ? h('div.dc-msg.lr-reply', h('p', answer.reply), h('small', `The agent, ${relTime(answer.answered)}`)) : null),
    h('div.sec', { style: { '--d': 1 } },
      h('h4', 'Who reads it'),
      h('p', `The agent that builds ${part ? `the ${part.toLowerCase()}` : `the ${placeWords(record, note)} screen`} reads it in its work order. It blocks nothing.`)),
    h('div.sec', { style: { '--d': 2 } },
      h('h4', 'Change it'),
      text,
      pathWarning(text),
      h('div.lr-acts', h('button.btn.sm', { type: 'button', onclick: async () => { if (await ctx.actions.applyOp('removeNote', note.id)) close?.(); } }, 'Remove from the spec'), save)),
  ];
}

/** The chip beside the Comment button while the agent has work: it opens the thread it is on. */
export function agentChip(ctx, onOpen) {
  const el = h('button.btn.quiet.sm.lr-chip', { type: 'button', hidden: true });
  const paint = () => {
    const s = ctx.state.get();
    const busy = s.view ? busyAsks(s.view.record) : [];
    el.hidden = !busy.length;
    if (!busy.length) return;
    const now = busy.filter((r) => r.state === 'working');
    clear(el, h('i.job-dot'), h('span', now.length ? `Agent is changing ${now.length === 1 ? 'the drawing' : `${now.length} things`}` : 'Waiting for the agent'));
    el.onclick = () => onOpen(`${REQ}${(now[0] ?? busy[0]).id}`);
  };
  ctx.state.select((s) => [s.view?.record.requests, s.job?.state], paint, { now: true });
  return el;
}

/** The right pane's list of what is with the agent and what is in the spec. Null when there is neither. */
export function asksPane(record, onOpen) {
  const open = requestsOf(record).filter((r) => r.state === 'waiting' || r.state === 'working' || r.state === 'failed');
  const notes = notesOf(record);
  if (!open.length && !notes.length) return null;
  const row = (id, title, sub, cls) => h(`button.lr-row${cls ? `.${cls}` : ''}`, { type: 'button', onclick: () => onOpen(id) }, h('b', title), h('small', sub));
  return h('div.sec.lr-pane', { style: { '--d': 1 } },
    open.length ? [h('h4', 'With the agent'), h('div.lr-rows', open.map((r) => row(`${REQ}${r.id}`, r.text, `${placeWords(record, r)} · ${STATE_WORDS[r.state]}`, r.state === 'failed' ? 'warn' : r.state)))] : null,
    notes.length ? [h('h4', `${notes.length === 1 ? 'A note' : `${notes.length} notes`} in the spec`), h('p', 'What the drawings cannot show. Each reaches only the agent that builds that screen or part.'),
      h('div.lr-rows', notes.map((n) => row(`${NOTE}${n.id}`, n.text, placeWords(record, n))))] : null);
}
