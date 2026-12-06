// The Backlog step's item list (PL-528): the one place every route's items are proposed, edited and written. Before
// confirm it lists the proposal (a card per item with its scope, Edit and Drop); Write writes the kept items once to
// the project's BACKLOG.md and work/ (src/server/backlog-items.js). After, the same list holds the written items, and
// once the plan runs each item's work orders show inside it on the order list (backlog/list.js groups them by item).
// A concept's Make a backlog opens this step and starts its proposal here; there is no other confirm sheet.
//
// Saved to (PL-215): a project with a code folder writes to it, shown read only. One with none is offered a folder on
// this machine, which the owner may change by typing a path; Write makes it, and a folder that already has files is
// used only after the owner says yes. Visitors see the folder's name and cannot change it.
import { dispositionWords, heldBy, scopeRows, scenariosText } from '/core/backlog-items.js';
import { request } from '../api.js';
import { actions, getState } from '../state.js';
import { clear, clock, h, icon, plural, shortDir, toast } from '../ui.js';

const enc = encodeURIComponent;
const POLL_MS = 1500;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MAX_PATH = 40; // what fits the line in monospace, so the folder's own name always shows
/** A long path shortened in the middle, its start and its last folders kept. */
const middle = (text, max = MAX_PATH) => (text.length <= max ? text : `${text.slice(0, Math.ceil(max * 0.35))}…${text.slice(text.length - Math.floor(max * 0.65) + 1)}`);
const ROUTE_WORDS = {
  feature: ['Feature', 'An agent splits the slice\'s scenarios into items a person can use one at a time, with the screens Layout drew. What waits for the next slice is one item.'],
  single: ['One scenario', 'One item: the scenario this change decided, with the screens Layout drew.'],
  concept: ['Concept', 'An agent slices the concept\'s spec and screens into items a person can use one at a time.'],
  refactor: ['Refactor UI/UX', 'An agent splits the accepted refactor\'s scenarios into items, with its refactored screens.'],
};

/**
 * The item list of one feature. `onChange()` repaints the step; `frame` goes to other steps. Returns { load, data,
 * wants(hasPlan), center(), pane(), proposeIfDue(), written() }.
 */
export function itemList({ projectId, featureId, frame, onChange, onWritten }) {
  const base = `/api/projects/${enc(projectId)}/features/${enc(featureId)}/backlog-items`;
  let data = null;
  let error = null;
  let editing = null;      // the index of the item open in the right pane
  let running = null;      // a concept's proposal run: { job, name, started }
  let busy = false;
  let proposedOnce = false;
  let where = null;        // the Saved to line, made once per proposal
  const opened = new Set(); // the items whose assumptions are open to read
  const owner = () => getState().me?.owner !== false;
  /** Keyboard focus to what the last action leaves in its place, once the list is drawn again. */
  const focusSoon = (selector) => setTimeout(() => document.querySelector(selector)?.focus());

  async function load() {
    try {
      data = await request('GET', base);
      error = null;
    } catch (e) {
      error = e.message;
    }
    onChange();
    return data;
  }
  const proposal = () => (data?.proposal && !data.proposal.written ? data.proposal : null);
  const items = () => proposal()?.result.items ?? [];
  const dropped = () => new Set(proposal()?.dropped ?? []);

  /**
   * A feature proposes from its spec when the step opens ready with nothing proposed, cancelled or written. A proposal
   * run already going (the page was opened again while it ran) is followed instead of started twice.
   */
  function proposeIfDue() {
    if (!data || proposedOnce || !owner() || data.route === 'concept' || !data.ready || data.proposal || data.cancelled || data.written.length) return;
    proposedOnce = true;
    const job = getState().job;
    if (job?.state === 'running' && job.stage === 'backlog') {
      follow(job, 'the spec').catch((e) => toast(e.message, { ms: 8000 })).finally(load);
      return;
    }
    propose();
  }

  async function propose(n) {
    if (busy) return;
    busy = true;
    onChange();
    try {
      const reply = await request('POST', base, n ? { n } : {});
      if (reply.job) await follow(reply.job, n ? data?.concepts?.find((c) => c.n === n)?.name ?? 'the concept' : 'the spec');
    } catch (e) {
      toast(e.message, { ms: 8000 });
    } finally {
      busy = false;
      editing = null;
      where = null;
      await load();
    }
  }

  /** Follows a proposal run until it ends. */
  async function follow(job, name) {
    running = { job: job.id, name, started: Date.now() };
    onChange();
    try {
      while (job.state === 'running') {
        await wait(POLL_MS);
        job = await request('GET', `/api/jobs/${enc(job.id)}`);
        onChange();
      }
      if (job.state !== 'done') toast(job.error || 'No items were proposed.', { ms: 8000 });
    } finally {
      running = null;
    }
  }

  async function change(body) {
    try {
      data = await request('POST', `${base}/edit`, { job: proposal().job, ...body });
      return true;
    } catch (e) {
      toast(e.message, { quiet: true, ms: 6000 });
      return false;
    } finally {
      onChange();
    }
  }

  async function cancel() {
    const job = proposal()?.job;
    if (!job) return;
    try {
      data = await request('POST', `${base}/discard`, { job });
      editing = null;
      where = null;
      proposedOnce = true; // Cancel leaves the step without a proposal; Propose again makes a fresh one
      toast('The proposal is discarded. Nothing was written.', { quiet: true });
    } catch (e) {
      toast(e.message, { quiet: true });
    }
    onChange();
    focusSoon('.bl-it-empty .btn, .bl-page-h h1');
  }

  async function write() {
    const job = proposal()?.job;
    if (!job || busy) return;
    let done = false;
    busy = true;
    onChange();
    try {
      const written = await request('POST', `${base}/write`, { job, ...(where?.body() ?? {}) });
      editing = null;
      const folder = middle(shortDir(written.dir) || written.repo);
      const made = written.setUp?.created ? ' Playout made the folder, with Git.' : '';
      toast(`${plural(written.items.length, 'item')} written to BACKLOG.md and work/ in ${folder}: ${written.items.map((x) => x.id).join(', ')}.${made} Not committed.`, {
        action: owner() ? { label: 'Open folder', on: () => request('POST', `/api/projects/${enc(projectId)}/backlog-folder/open`, {}).catch((e) => toast(e.message, { ms: 8000 })) } : undefined,
        ms: 10000,
      });
      // The record now keeps the written items: the feature is read again.
      await actions.refreshFeature();
      done = true;
    } catch (e) {
      if (e.status === 409 && e.body?.reason === 'not-empty') where?.ask(e.body.folder);
      else toast(e.message, { ms: 8000 });
    } finally {
      busy = false;
      await load();
    }
    // The written list starts at its top, where its heading takes the focus the Write button had.
    if (done) setTimeout(() => onWritten?.());
  }

  // ---------- the center: one list ----------

  const titleOf = (i) => items()[i]?.title ?? `item ${i + 1}`;
  const writtenTitle = (id) => { const w = data.written.find((x) => x.item === id); return w ? `${w.item} ${w.title}` : id; };

  function card(item, i, problems) {
    if (dropped().has(i)) {
      return h('div.bl-it.gone', { data: { i: String(i) } },
        h('div.bl-it-h', h('span', 'Dropped: ', h('b', item.title)),
          h('button.btn.sm', { type: 'button', data: { k: `undo-${i}` }, attrs: { 'aria-label': `Undo dropping ${item.title}` }, onclick: async () => { if (await change({ i, drop: false })) focusSoon(`.bl-it[data-i="${i}"] .bl-it-drop`); } }, 'Undo')));
    }
    const screens = item.screens.map((id) => data.proposal.result.screens?.find((s) => s.id === id)?.title ?? id);
    const held = heldBy(item).length > 0;
    return h('div.bl-it', { data: { i: String(i), held: held ? '1' : null }, attrs: { 'aria-current': editing === i ? 'true' : null } },
      h('div.bl-it-h',
        h('b.bl-it-t', item.title),
        h('span.tag', held ? 'Needs decision' : 'Proposed'),
        item.edited ? h('span.tag', 'Edited') : null,
        owner() ? h('span.bl-it-b',
          h('button.btn.sm.bl-it-edit-b', { type: 'button', data: { k: `edit-${i}` }, attrs: { 'aria-label': `Edit ${item.title}`, 'aria-expanded': String(editing === i) }, onclick: () => { editing = i; onChange(); } }, 'Edit'),
          h('button.btn.sm.bl-it-drop', { type: 'button', data: { k: `drop-${i}` }, attrs: { 'aria-label': `Drop ${item.title}` }, onclick: async () => { if (editing === i) editing = null; if (await change({ i, drop: true })) focusSoon(`.bl-it[data-i="${i}"] button`); } }, 'Drop')) : null),
      h('p.bl-it-m', [screens.length ? `Screens: ${screens.join(', ')}` : 'No screen drawn yet', plural(item.scenarios.length, 'scenario')].join(' · ')),
      h('dl.bl-it-s', scopeRows(item, titleOf).flatMap(([k, v, list]) => [h('dt', k), h('dd', list ? assumptionsCell(i, v, list) : Array.isArray(v) ? h('ul.bl-it-l', v.map((x) => h('li', x))) : v)])),
      specLine({ job: proposal().job }, proposal().revision, proposal().spec),
      problems?.length ? h('p.bl-it-x', { attrs: { role: 'alert' } }, problems.join(' ')) : null);
  }

  /**
   * The Assumptions line (PL-222): how many and how they stand, opened to read each with its owner and disposition.
   * The owner of the step sets each one: Accept as default, or Needs a decision, which holds the item when written.
   */
  function assumptionsCell(i, summary, list) {
    if (!list.length) return summary;
    const open = opened.has(i);
    const toggle = h('button.lk.bl-as-k', { type: 'button', data: { k: `assumptions-${i}` }, attrs: { 'aria-expanded': String(open) }, onclick: () => { if (open) opened.delete(i); else opened.add(i); onChange(); } }, summary);
    if (!open) return toggle;
    return [toggle, h('ul.bl-as', list.map((a, at) => h('li.bl-as-a', { data: { disposition: a.disposition } },
      h('div.bl-as-t', h('span', a.text), h('span.bl-as-w', [a.owner ? `Owner: ${a.owner}` : null, dispositionWords(a), a.note].filter(Boolean).join(' · '))),
      owner() && a.disposition !== 'answered'
        ? h('button.btn.sm', { type: 'button', data: { k: `disposition-${i}-${at}` }, attrs: { 'aria-label': `${a.disposition === 'decision' ? 'Accept as default' : 'Needs a decision'}: ${a.text}` }, onclick: async () => { if (await change({ i, item: { disposition: { at, to: a.disposition === 'decision' ? 'default' : 'decision' } } })) focusSoon(`[data-k="disposition-${i}-${at}"]`); } },
          a.disposition === 'decision' ? 'Accept as default' : 'Needs a decision')
        : null)))];
  }

  /** "From spec revision 7f3a2c1 · <spec>": the spec as it was at that revision, opened in a new tab (PL-222). */
  function specLine(which, revision, file) {
    if (!revision) return null;
    const href = `${base}/spec?${new URLSearchParams(which)}`;
    return h('p.bl-it-rev', `From spec revision ${revision}`, file ? [' · ', h('a.lk', { href, attrs: { target: '_blank', rel: 'noopener' } }, file)] : null);
  }

  function writtenCard(w) {
    const later = data.route === 'concept' ? `Built from its folder, work/${w.item}/.`
      : w.scenarios?.length ? `Work orders: one for each of its ${plural(w.scenarios.length, 'scenario')}, once the plan runs.` : 'Built from its folder.';
    return h('div.bl-it.done', { data: { item: w.item } },
      h('div.bl-it-h', h('b.bl-it-t', h('code', w.item), ' ', w.title), h('span.tag', w.status ?? 'not in the backlog')),
      h('dl.bl-it-s', h('dt', 'Waits on'), h('dd', w.waits?.length ? w.waits.map(writtenTitle).join(', ') : 'Nothing. Works on its own.')),
      h('p.bl-it-m', later),
      w.spec ? specLine({ item: w.item }, w.revision, w.spec) : null);
  }

  function sourceLine() {
    const p = proposal();
    const kept = items().length - dropped().size;
    const from = p.route === 'concept' ? `Proposed from the spec of ${p.result.name}${p.revision ? ` at revision ${p.revision}` : ''}` : `Proposed from the spec at revision ${p.revision}`;
    return [from, dropped().size ? `${kept} of ${plural(items().length, 'item')} kept` : plural(items().length, 'item'), p.result.sizeNote, 'nothing is written until you confirm'].filter(Boolean).join(' · ');
  }

  function folderWords() {
    const f = data.folder;
    return f?.linked ? middle(shortDir(f.path) || f.path) : 'a new folder';
  }

  function proposalNodes() {
    const p = proposal();
    const kept = items().length - dropped().size;
    return [
      h('header.bl-page-h', h('div.bl-page-t', h('h1', { attrs: { tabindex: '-1' } }, 'Backlog items')), h('p.bl-it-src', sourceLine())),
      // No agent split the slice: the items are one per slice, and the person is told so (and the owner why).
      p.result.note ? h('p.bl-warn', { attrs: { role: 'status' } }, p.result.note, owner() && p.result.why ? h('span.dimmer', ` (${p.result.why})`) : null) : null,
      p.stale ? h('p.bl-warn', { attrs: { role: 'alert' } }, h('b', 'The spec changed since this proposal. '), `It was proposed from revision ${p.revision}; the spec is at ${data.revision} now. `,
        owner() ? h('button.lk', { type: 'button', onclick: async () => { await cancel(); propose(); } }, 'Propose again') : null) : null,
      h('div.bl-its', { attrs: { role: 'list', 'aria-label': 'Proposed backlog items' } }, items().map((item, i) => card(item, i, data.problems?.[i]))),
      h('div.bl-it-foot',
        // PL-222: how many of them an assumption holds as Needs decision.
        h('span', `${plural(kept, 'item')} to BACKLOG.md in ${folderWords()}.${p.held ? ` ${p.held} will be held as Needs decision.` : ''}`),
        owner() ? h('span.bl-it-acts',
          h('button.btn', { type: 'button', disabled: busy, data: { k: 'cancel' }, onclick: cancel }, 'Cancel'),
          h('button.btn.pri', { type: 'button', disabled: busy || !kept || p.stale, data: { primary: '1', k: 'write' }, onclick: write }, busy ? 'Writing…' : `Write ${plural(kept, 'item')}`)) : h('span.dimmer', 'The person running Playout writes them.')),
      ...writtenNodes({ heading: true }),
    ];
  }

  function writtenNodes({ heading = false } = {}) {
    if (!data.written.length) return [];
    const revs = [...new Set(data.written.map((w) => w.revision).filter(Boolean))];
    return [
      heading ? h('h2.bl-it-sub', 'Written') : h('header.bl-page-h', h('div.bl-page-t', h('h1', { attrs: { tabindex: '-1' } }, 'Backlog items')),
        h('p.bl-it-src', `Written from the spec${revs.length ? ` at revision ${revs.join(', ')}` : ''} · ${plural(data.written.length, 'item')} in BACKLOG.md`)),
      h('div.bl-its', { attrs: { role: 'list', 'aria-label': 'Written backlog items' } }, data.written.map(writtenCard)),
    ];
  }

  function proposeNodes() {
    const words = ROUTE_WORDS[data.route] ?? ROUTE_WORDS.feature;
    if (running) {
      return [h('header.bl-page-h', h('div.bl-page-t', h('h1', { attrs: { tabindex: '-1' } }, 'Backlog items')), h('p.bl-it-src', `${words[0]}: ${words[1]}`)),
        h('div.bl-planning', { attrs: { role: 'status' } }, h('i.job-dot'),
          h('div', h('b', `Slicing ${running.name} into backlog items`), h('code.bl-jobline', 'One agent run. Nothing is written until you confirm.')),
          h('span.bl-elapsed', clock(Date.now() - running.started)),
          owner() ? h('button.btn.sm', { type: 'button', onclick: () => request('POST', `/api/jobs/${enc(running.job)}/stop`, {}).catch((e) => toast(e.message)) }, icon('stop'), 'Stop') : null)];
    }
    const acts = !data.ready ? [] : data.route === 'concept'
      ? data.concepts.filter((c) => c.spec).map((c) => h('button.btn.pri', { type: 'button', disabled: busy || !owner(), onclick: () => propose(c.n) }, `Propose items from ${c.name}`))
      : [h('button.btn.pri', { type: 'button', disabled: busy || !owner(), onclick: () => propose() }, busy ? 'Proposing…' : 'Propose items')];
    return [
      h('header.bl-page-h', h('div.bl-page-t', h('h1', { attrs: { tabindex: '-1' } }, 'Backlog items')), h('p.bl-it-src', `${words[0]}: ${words[1]}`)),
      h('div.bl-it-empty',
        h('p', data.ready ? 'Nothing is proposed yet. Nothing is written until you confirm.' : data.why),
        acts.length ? h('div.bl-it-acts', acts) : data.ready ? null : h('div.bl-it-acts', h('button.btn', { type: 'button', onclick: () => frame.go(data.route === 'concept' ? 'brief' : data.why?.includes('Layout') ? 'layout' : 'spec') }, 'Go there'))),
      ...writtenNodes({ heading: true }),
    ];
  }

  // ---------- the right pane ----------

  function editPane(i) {
    const item = items()[i];
    const field = (label, el) => h('label.bl-it-f', h('span', label), el);
    const title = h('input.in', { value: item.title, attrs: { maxlength: '100', 'aria-label': 'Title' } });
    const scen = h('textarea.in.mono.bl-it-gh', { attrs: { rows: '10', spellcheck: 'false', 'aria-label': 'Scenarios' } });
    scen.value = scenariosText(item.scenarios);
    const size = h('input.in', { value: item.size ?? '', attrs: { 'aria-label': 'Size' } });
    const others = items().map((x, j) => ({ x, j })).filter(({ j }) => j !== i && !dropped().has(j));
    const waits = others.map(({ x, j }) => h('label.bl-it-w', h('input', { type: 'checkbox', checked: (item.waits ?? []).includes(j), data: { j: String(j) } }), h('span', x.title)));
    const assumed = h('textarea.in.bl-it-ta', { attrs: { rows: '3', 'aria-label': 'Assumptions, one a line' } });
    assumed.value = (item.assumptions ?? []).join('\n');
    const notIn = h('textarea.in.bl-it-ta', { attrs: { rows: '3', 'aria-label': 'Not in this item, one a line' } });
    notIn.value = (item.notIn ?? []).join('\n');
    const save = async () => {
      const ok = await change({ i, item: {
        title: title.value, scenarios: scen.value, size: size.value,
        waits: waits.map((el) => el.querySelector('input')).filter((b) => b.checked).map((b) => Number(b.dataset.j)),
        assumptions: assumed.value, notIn: notIn.value,
      } });
      if (ok) { editing = null; onChange(); focusSoon(`.bl-it[data-i="${i}"] .bl-it-edit-b`); }
    };
    const close = () => { editing = null; onChange(); focusSoon(`.bl-it[data-i="${i}"] .bl-it-edit-b`); };
    const form = h('form.sec.bl-it-edit', {
      onsubmit: (e) => { e.preventDefault(); save(); },
      onkeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } },
    },
    h('h3', 'Edit item'),
    field('Title', title),
    field('Scenarios', scen),
    field('Size', size),
    h('fieldset.bl-it-f', h('legend', 'Waits on'), waits.length ? waits : h('p.dimmer', 'No other item to wait on.')),
    field('Assumptions, one a line', assumed),
    field('Not in this item, one a line', notIn),
    h('div.bl-it-acts', h('button.btn.pri', { type: 'submit' }, 'Save'), h('button.btn', { type: 'button', onclick: close }, 'Cancel')));
    // Without preventScroll: on a phone the pane is below the list, and the focus brings it into view.
    requestAnimationFrame(() => { if (!form.contains(document.activeElement)) title.focus(); });
    return [form];
  }

  function routePane() {
    const [name, text] = ROUTE_WORDS[data.route] ?? ROUTE_WORDS.feature;
    where ??= savedTo(data.folder, owner(), () => write());
    return [
      h('div.sec', h('div.sec-k', h('span', 'From this route'), h('span.tag', name)), h('h3', proposal() ? 'Check the items, then write them' : 'Backlog items'), h('p', text),
        h('p', data.route === 'concept'
          ? 'Make a backlog on the concepts canvas opens this list. Each written item is built from its own folder.'
          : 'The same list opens from a concept\'s Make a backlog and from an accepted refactor. Each item\'s scenarios become its work orders once the plan runs.')),
      proposal() ? h('div.sec', h('h4', 'Saved to'), where.el) : null,
    ];
  }

  return {
    load,
    get data() { return data; },
    get error() { return error; },
    proposeIfDue,
    propose,
    /** Whether the list takes the center: a proposal to confirm, or no work orders yet. */
    wants: (hasPlan) => Boolean(data) && (Boolean(proposal()) || Boolean(running) || !hasPlan),
    /** Whether a plan's orders belong to no item yet: the order list offers to propose them. */
    unwritten: () => Boolean(data) && !data.written.length && !proposal(),
    written: () => data?.written ?? [],
    key: () => JSON.stringify([proposal()?.job, proposal()?.result.items.length, [...dropped()], editing, data?.written.length, Boolean(running), busy]),
    center: () => {
      if (error && !data) return [h('p.bl-warn', error)];
      if (proposal()) return proposalNodes();
      if (running || !data.written.length) return proposeNodes();
      // A concept can propose again, from the same concept or another (each proposal is written once).
      const more = data.route === 'concept' && data.ready && owner()
        ? h('div.bl-it-acts', data.concepts.filter((c) => c.spec).map((c) => h('button.btn', { type: 'button', disabled: busy, onclick: () => propose(c.n) }, `Propose more from ${c.name}`)))
        : null;
      return [...writtenNodes(), more];
    },
    pane: () => (editing !== null && items()[editing] ? editPane(editing) : routePane()),
    editing: () => editing,
  };
}

/**
 * The Saved to line: { el, body() } where body() is what Write sends besides the proposal, and ask(folder) shows the
 * yes the server asked for before a folder with files is used. `where`: the server's { path, linked, exists, empty }.
 */
function savedTo(where, owner, write) {
  const state = { path: where?.path ?? '', typed: false, confirmed: false };
  const changeable = owner && where && !where.linked;
  const pathEl = h('span.bl-sv-path');
  const note = h('p.bl-sv-note');
  const ask = h('div.bl-sv-ask', { attrs: { role: 'alert' }, hidden: true });
  const input = h('input.in.mono', { spellcheck: false, attrs: { 'aria-label': 'Folder for this backlog', autocapitalize: 'off', autocomplete: 'off' } });
  const editor = h('div.bl-sv-edit', { hidden: true },
    input,
    h('button.btn.sm', { type: 'button', onclick: () => use() }, 'Use'),
    h('button.btn.sm', { type: 'button', onclick: () => edit(false) }, 'Cancel'));
  const change = changeable ? h('button.btn.sm.bl-sv-change', { type: 'button', onclick: () => edit(true) }, 'Change') : null;
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); use(); }
  });

  function show() {
    pathEl.textContent = middle(shortDir(state.path) || state.path);
    pathEl.title = state.path;
    note.textContent = where?.linked ? 'The items are added to this project\'s backlog.'
      : !owner ? 'The person running Playout chooses where this backlog is saved.'
        : state.typed ? 'Playout creates this folder when you write the items, and asks first if it already has files.'
          : where?.exists ? 'Playout uses this empty folder when you write the items.' : 'Playout creates this folder when you write the items.';
  }
  function edit(on) {
    editor.hidden = !on;
    if (change) change.hidden = on;
    if (on) { input.value = state.path; input.focus(); input.select(); } else change?.focus();
  }
  function use() {
    const typed = input.value.trim();
    if (!typed) return toast('Type the full path of a folder.', { quiet: true });
    if (typed !== state.path) Object.assign(state, { path: typed, typed: true, confirmed: false });
    ask.hidden = true;
    edit(false);
    show();
  }
  show();
  const el = h('div.bl-sv-where',
    h('div.bl-sv-saved', icon('folder'), h('span.bl-sv-label', 'Saved to'), pathEl, change),
    editor, note, ask);
  return {
    el,
    body: () => (where?.linked ? {} : { folder: state.path, confirm: state.confirmed }),
    ask(folder) {
      clear(ask,
        h('p', h('b', shortDir(folder) || folder), ' already has files. Use it for this backlog? Playout adds BACKLOG.md and work/ there and never overwrites a file.'),
        h('div.bl-sv-ask-b',
          h('button.btn.sm.pri', { type: 'button', onclick: () => { state.confirmed = true; ask.hidden = true; write(); } }, 'Use this folder'),
          h('button.btn.sm', { type: 'button', onclick: () => { ask.hidden = true; edit(true); } }, 'Choose another')));
      ask.hidden = false;
    },
  };
}
