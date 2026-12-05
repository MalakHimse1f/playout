// Make a backlog (PL-187), on the concepts canvas: one agent run proposes backlog items from the concept shown
// (src/server/concept-backlog.js), a sheet lists them with checkboxes, and only Write backlog writes the ones checked
// into the project's BACKLOG.md and work/ folders. Cancel writes nothing. The written items are on the project page's
// Backlog list, which the toast opens.
//
// Saved to (PL-215): the sheet says which folder the backlog goes in. A project with a code folder shows it, read only.
// One with none is offered a folder on this machine (src/server/backlog-folder.js), which the owner may change by
// typing a path; Write backlog makes it, and a folder that already has files is used only after the owner says yes.
// Visitors see the folder's name and cannot change it.
import { navigate } from '../app.js';
import { request } from '../api.js';
import { getState } from '../state.js';
import { dialog, h, icon, plural, shortDir, toast } from '../ui.js';

const enc = encodeURIComponent;
const POLL_MS = 1500;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MAX_PATH = 40; // what fits the sheet's line in monospace, so the folder's own name always shows
/** A long path shortened in the middle, its start and its last folders kept. */
const middle = (text, max = MAX_PATH) => (text.length <= max ? text : `${text.slice(0, Math.ceil(max * 0.35))}…${text.slice(text.length - Math.floor(max * 0.65) + 1)}`);

/**
 * The Saved to line: { el, body() } where body() is what Write backlog sends besides the items, and ask(folder) shows
 * the yes the server asked for before a folder with files is used. `where`: the server's { path, linked, exists, empty }.
 */
function savedTo(where, owner, api, write) {
  const state = { path: where.path, typed: false, confirmed: false };
  const changeable = owner && !where.linked;
  const pathEl = h('span.cx-bl-path');
  const note = h('p.cx-bl-note');
  const ask = h('div.cx-bl-ask', { attrs: { role: 'alert' }, hidden: true });
  const input = h('input.in.mono', { spellcheck: false, attrs: { 'aria-label': 'Folder for this backlog', autocapitalize: 'off', autocomplete: 'off' } });
  const editor = h('div.cx-bl-edit', { hidden: true },
    input,
    h('button.btn.sm', { type: 'button', onclick: () => use() }, 'Use'),
    h('button.btn.sm', { type: 'button', onclick: () => edit(false) }, 'Cancel'));
  const change = changeable ? h('button.btn.sm.cx-bl-change', { type: 'button', onclick: () => edit(true) }, 'Change') : null;
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); use(); }
  });

  function show() {
    pathEl.textContent = middle(shortDir(state.path) || state.path);
    pathEl.title = state.path;
    note.textContent = where.linked ? 'The backlog is added to this project\'s folder.'
      : !owner ? 'The person running Playout chooses where this backlog is saved.'
        : state.typed ? 'Playout creates this folder when you write the backlog, and asks first if it already has files.'
          : where.exists ? 'Playout uses this empty folder when you write the backlog.' : 'Playout creates this folder when you write the backlog.';
  }
  function edit(on) {
    editor.hidden = !on;
    if (change) change.hidden = on;
    if (on) { input.value = state.path; input.focus(); input.select(); } else change?.focus();
  }
  function use() {
    const typed = input.value.trim();
    if (!typed) return api.error('Type the full path of a folder.');
    api.error('');
    if (typed !== state.path) Object.assign(state, { path: typed, typed: true, confirmed: false });
    ask.hidden = true;
    edit(false);
    show();
  }
  show();
  const el = h('div.cx-bl-where',
    h('div.cx-bl-saved', icon('folder'), h('span.cx-bl-label', 'Saved to'), pathEl, change),
    editor, note, ask);
  return {
    el,
    body: () => (where.linked ? {} : { folder: state.path, confirm: state.confirmed }),
    ask(folder) {
      ask.replaceChildren(
        h('p', h('b', shortDir(folder) || folder), ' already has files. Use it for this backlog? Playout adds BACKLOG.md and work/ there and never overwrites a file.'),
        h('div.cx-bl-ask-b',
          h('button.btn.sm.pri', { type: 'button', onclick: () => { state.confirmed = true; ask.hidden = true; write(); } }, 'Use this folder'),
          h('button.btn.sm', { type: 'button', onclick: () => { ask.hidden = true; edit(true); } }, 'Choose another')));
      ask.hidden = false;
    },
  };
}

/** The "Make a backlog" button; `concept()` is the concept on screen when it is pressed. */
export function backlogButton({ projectId, featureId, concept }) {
  const base = `/api/projects/${enc(projectId)}/features/${enc(featureId)}/concepts`;
  const button = h('button.btn.sm.cx-make', { type: 'button', onclick: () => make() }, 'Make a backlog');

  async function make() {
    const c = concept();
    if (!c || button.disabled) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = `Slicing ${c.name}…`;
    let job;
    try {
      job = (await request('POST', `${base}/${c.n}/backlog`, {})).job;
      while (job.state === 'running') {
        await wait(POLL_MS);
        job = await request('GET', `/api/jobs/${enc(job.id)}`);
      }
    } catch (error) {
      toast(error.message, { ms: 8000 });
      return;
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      button.textContent = 'Make a backlog';
    }
    if (job.state !== 'done') return toast(job.error || 'No backlog was proposed.', { ms: 8000 });
    preview(c, job);
  }

  async function preview(c, job) {
    const { items } = job.result;
    const titles = new Map(c.screens.map((s) => [s.id, s.title]));
    const boxes = items.map(() => h('input', { type: 'checkbox', checked: true }));
    let where;
    try {
      where = await request('GET', `/api/projects/${enc(projectId)}/backlog-folder`);
    } catch (error) {
      return toast(error.message, { ms: 8000 });
    }
    const owner = getState().me?.owner !== false;
    let saved;
    /** Writes the items checked; a folder with files comes back as a question in the sheet, nothing written. */
    const write = async (api) => {
      const picked = boxes.flatMap((b, i) => (b.checked ? [i] : []));
      if (!picked.length) throw new Error('Check at least one item to write.');
      try {
        return await request('POST', `${base}/${c.n}/backlog/write`, { job: job.id, picked, ...saved.body() });
      } catch (error) {
        if (error.status === 409 && error.body?.reason === 'not-empty') { saved.ask(error.body.folder); api.error(''); return undefined; }
        throw error;
      }
    };
    const written = await dialog({
      title: `Make a backlog from ${c.name}`,
      sub: 'One item per buildable slice. Nothing is written until you press Write backlog.',
      cls: 'cx-bl',
      body: (api) => {
        saved = savedTo(where, owner, api, async () => {
          api.busy(true);
          try {
            const value = await write(api);
            if (value !== undefined) api.close(value);
          } catch (error) {
            api.error(error.message);
          } finally {
            api.busy(false);
          }
        });
        return [saved.el, h('ul.cx-bl-list', items.map((item, i) => h('li', h('label',
          boxes[i],
          h('span.cx-bl-t', h('b', item.title),
            h('small', h('span.tag', 'Enhancement'), ' ', plural(item.screens.length, 'screen'), ': ', item.screens.map((id) => titles.get(id) ?? id).join(', '),
              ' · ', plural(item.scenarios.length, 'scenario')))))))];
      },
      actions: [
        { label: 'Cancel' },
        { label: 'Write backlog', primary: true, on: (api) => write(api) },
      ],
    });
    if (!written) return;
    const folder = middle(shortDir(written.dir) || written.repo);
    const made = written.setUp?.created ? ' Playout made the folder, with Git.' : '';
    toast(`Wrote ${plural(written.items.length, 'item')} to ${folder}: ${written.items.map((x) => x.id).join(', ')}.${made} Not committed.`, {
      action: owner
        ? { label: 'Open folder', on: () => request('POST', `/api/projects/${enc(projectId)}/backlog-folder/open`, {}).catch((error) => toast(error.message, { ms: 8000 })) }
        : { label: 'Open the backlog', on: () => navigate(`/p/${enc(projectId)}`) },
      ms: 10000,
    });
  }

  return button;
}
