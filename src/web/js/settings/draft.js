// What a person has changed and not saved yet: playout.json as a draft of its fields, and the two files as text.
// Drafts live here, per project, for as long as the page is open, so leaving settings never loses them.
// Every save reads the file again first: what changed on disk meanwhile is kept, or shown, never overwritten unseen.

import { api } from '../api.js';
import { actions } from '../state.js';
import { changes, clone, equal, fileText, problems, read, rebase, revert, write } from './model.js';
import { ownSettingsMove } from './own-writes.js';
import { basisProblem } from './rules.js';

const drafts = new Map(); // project id → { settings, files }

export function draftsFor(project) {
  let d = drafts.get(project.id);
  if (!d) {
    d = { settings: settingsDraft(project), files: { 'PROJECT.md': fileDraft(project, 'PROJECT.md'), 'AGENTS.md': fileDraft(project, 'AGENTS.md') } };
    drafts.set(project.id, d);
  }
  d.settings.sync(project.settings, project.revisions?.['playout.json']);
  d.files['PROJECT.md'].sync(project.projectMd, project.revisions?.['PROJECT.md']);
  d.files['AGENTS.md'].sync(project.teamMd, project.revisions?.['AGENTS.md']);
  return d;
}

export const isDirty = (d) => Boolean(d) && (d.settings.dirty() || Object.values(d.files).some((f) => f.dirty()));

/** What is unsaved, by file name. */
export const unsaved = (d) => [d.settings.dirty() ? 'playout.json' : null, ...Object.entries(d.files).filter(([, f]) => f.dirty()).map(([name]) => name)].filter(Boolean);

addEventListener('beforeunload', (e) => {
  if ([...drafts.values()].some(isDirty)) { e.preventDefault(); e.returnValue = ''; }
});

function listeners() {
  const set = new Set();
  return { on(fn) { set.add(fn); return () => set.delete(fn); }, tell(why) { for (const fn of [...set]) fn(why); } };
}

// ---------- playout.json ----------

const MOVED = 'playout.json changed on disk while you were editing, and saving would write over that change. Discard your draft to load the file as it is now, then make your changes again.';

function settingsDraft(project) {
  const bus = listeners();
  const d = {
    base: clone(project.settings),
    now: clone(project.settings),
    // The revision (SHA-256 of playout.json's bytes) `base` was read at: a save rewrites the whole file, so one changed
    // since, if only by a reordered key or a blank line, is never written over (section 6).
    rev: project.revisions?.['playout.json'],
    theirs: null,
    theirsRev: undefined,
    saving: false,
    error: null,
    saved: null, // { changes, previous, at } after a save, until dismissed or something new changes
    note: '',
    evidence: null,
    restore: null,
    review: null,
    on: bus.on,
    dirty: () => changes(d.base, d.now).length > 0,
    changes: (context) => changes(d.base, d.now, context),
    problems: () => problems(d.base, d.now),

    set(path, value) {
      write(d.now, path, value);
      d.error = null;
      if (d.dirty()) d.saved = null;
      bus.tell('edit');
    },
    /** Several fields at once, painted once. */
    edit(fn) {
      fn((path, value) => write(d.now, path, value), d.now);
      d.error = null;
      if (d.dirty()) d.saved = null;
      bus.tell('edit');
    },
    revert(path) {
      revert(d.base, d.now, path);
      d.error = null;
      bus.tell('edit');
    },
    discard() {
      if (d.theirs) d.rev = d.theirsRev ?? d.rev;
      d.base = d.theirs ?? d.base;
      d.theirs = null;
      d.theirsRev = undefined;
      d.now = clone(d.base);
      d.error = null;
      d.evidence = d.restore = d.review = null;
      d.note = '';
      bus.tell('edit');
    },
    dismiss() {
      d.saved = null;
      d.error = null;
      bus.tell('state');
    },

    /** The file was read again: pending changes move onto it. */
    sync(settings, rev) {
      const moved = rev !== undefined && rev !== d.rev;
      // Back at the bytes the draft began from (an outside edit undone): the refusal those bytes moving gave is lifted.
      if (rev !== undefined && !moved && d.theirsRev !== undefined) {
        d.theirs = null;
        d.theirsRev = undefined;
        if (d.error === MOVED) d.error = null;
        bus.tell('disk');
      }
      // ponytail: any byte change under unsaved edits is a conflict, even a mergeable one; a format-keeping writer could merge it.
      // Playout's own saves (a build's crew, the default kit) are not: the edits move onto them by value, below (PL-157).
      if (moved && d.dirty() && !ownSettingsMove(project.id, d.rev, rev)) {
        if (d.theirs && equal(settings, d.theirs) && rev === d.theirsRev) return;
        d.theirs = clone(settings);
        d.theirsRev = rev;
        d.error = MOVED;
        bus.tell('disk');
        return;
      }
      if (moved) d.rev = rev;
      if (equal(settings, d.base)) return;
      const conflicts = d.changes().filter(({ path }) => {
        const disk = read(settings, path);
        return !equal(disk, read(d.base, path)) && !equal(disk, read(d.now, path));
      });
      if (conflicts.length && !d.restore) {
        if (equal(settings, d.theirs)) return;
        d.theirs = clone(settings);
        d.theirsRev = undefined;
        d.error = `Changed on disk while you were editing: ${conflicts.map((change) => change.label).join(', ')}. Discard your draft to review the saved values.`;
        bus.tell('disk');
        return;
      }
      d.theirs = null;
      d.theirsRev = undefined;
      d.now = rebase(d.base, d.now, settings);
      d.base = clone(settings);
      bus.tell('disk');
    },

    /** Writes the draft. Resolves true when saved; otherwise `error` holds the sentence to show. */
    async save(context) {
      if (d.saving) return false;
      const first = d.problems()[0];
      if (first) { d.error = first.text; bus.tell('state'); return false; }
      if (!d.dirty()) return true;
      d.saving = true;
      d.error = null;
      bus.tell('state');
      try {
        const fresh = await api.project(project.id);
        d.sync(fresh.settings, fresh.revisions?.['playout.json']);
        if (d.theirs) {
          d.error = d.theirsRev !== undefined ? MOVED : 'The same settings changed on disk while you were editing. Discard your draft to review the saved values.';
          return false;
        }
        const list = d.changes(context);
        if (!list.length) return true;
        const previous = clone(d.base);
        const next = clone(d.now);
        const payload = { base: d.rev ?? fresh.revision, note: d.note, evidence: d.evidence ?? undefined,
          ...(d.restore ? { restore: d.restore.id, basis: next.allowance?.basis, base: d.restore.base } : {}),
          ...(d.review ? { reviewJob: d.review } : {}) };
        const reply = await api.writeProjectFile(project.id, 'playout.json', fileText(next), saveRequest(d, payload, fileText(next)));
        d.base = clone(reply.settings);
        d.now = clone(reply.settings);
        d.rev = reply.revisions?.['playout.json'] ?? d.rev;
        d.saved = { changes: list, previous, receipt: reply.receipt?.id, at: Date.now() };
        d.evidence = d.restore = d.review = null;
        d.note = '';
        await actions.openProject(project.id, { quiet: true });
        return true;
      } catch (error) {
        d.error = error.message;
        return false;
      } finally {
        d.saving = false;
        bus.tell('state');
      }
    },

    /** Puts the fields of the last save back to what they were, and saves that. */
    async undoSave(context) {
      const last = d.saved;
      if (!last) return false;
      const back = clone(d.now);
      for (const c of last.changes) revert(last.previous, back, c.path);
      if (basisProblem(d.base, back)) {
        d.saved = null;
        d.error = 'The number before cannot come back on its old basis. Set it again and say what it rests on.';
        bus.tell('state');
        return false;
      }
      d.edit((set) => { for (const c of last.changes) revert(last.previous, d.now, c.path); });
      d.saved = null;
      return d.save(context);
    },
  };
  return d;
}

// ---------- PROJECT.md and AGENTS.md ----------

const lf = (text) => String(text ?? '').replace(/\r\n/g, '\n');

function saveRequest(draft, payload, text) {
  const key = JSON.stringify([payload, text]);
  if (draft.request?.key !== key) draft.request = { key, id: crypto.randomUUID() };
  return { ...payload, requestId: draft.request.id };
}

function fileDraft(project, name) {
  const bus = listeners();
  const source = name === 'PROJECT.md' ? project.projectMd : project.teamMd;
  const d = {
    name,
    crlf: String(source ?? '').includes('\r\n'),
    base: lf(source),
    text: lf(source),
    // The revision (SHA-256 of the file's bytes) the text in `base` was read at: what a save names, so a file
    // changed since, by a byte as small as a line ending, is never written over (section 6).
    rev: project.revisions?.[name],
    theirs: null, // what is on disk, when it changed under an edit
    theirsRev: undefined,
    saving: false,
    error: null,
    saved: null, // { before, after, at }
    note: '',
    on: bus.on,
    dirty: () => d.text !== d.base,
    type(text) {
      d.text = lf(text);
      d.error = null;
      if (d.dirty()) d.saved = null;
      bus.tell('type');
    },
    discard() {
      if (d.theirs !== null) d.rev = d.theirsRev;
      d.base = d.theirs ?? d.base;
      d.text = d.base;
      d.theirs = null;
      d.error = null;
      d.note = '';
      bus.tell('disk');
    },
    /** Keeps my text: the next save replaces what is on disk. */
    keepMine() {
      if (d.theirs !== null) d.rev = d.theirsRev;
      d.base = d.theirs ?? d.base;
      d.theirs = null;
      d.error = null;
      bus.tell('state');
    },
    sync(source, rev) {
      const disk = lf(source);
      const moved = rev !== undefined && rev !== d.rev; // the bytes changed, if not the text as shown
      if (disk === d.base && !(moved && d.dirty())) {
        if (moved) d.rev = rev;
        if (d.theirs !== null) { d.theirs = null; bus.tell('state'); }
        return;
      }
      d.crlf = String(source ?? '').includes('\r\n');
      if (!d.dirty() || disk === d.text) {
        d.base = d.text = disk;
        d.rev = rev ?? d.rev;
        d.theirs = null;
        bus.tell('disk');
      } else if (disk !== d.theirs || moved) {
        d.theirs = disk;
        d.theirsRev = rev;
        bus.tell('state');
      }
    },
    async save() {
      if (d.saving) return false;
      if (!d.dirty()) return true;
      d.saving = true;
      d.error = null;
      bus.tell('state');
      try {
        const fresh = await api.project(project.id);
        d.sync(name === 'PROJECT.md' ? fresh.projectMd : fresh.teamMd, fresh.revisions?.[name]);
        if (d.theirs !== null) { d.error = `${name} changed on disk. Choose which version to keep.`; return false; }
        if (!d.dirty()) return true;
        const before = d.base;
        const after = d.text;
        const text = d.crlf ? after.replace(/\n/g, '\r\n') : after;
        const reply = await api.writeProjectFile(project.id, name, text, saveRequest(d, { base: d.rev ?? fresh.revision, note: d.note }, text));
        d.base = after;
        d.rev = reply.revisions?.[name] ?? d.rev;
        d.saved = { before, after, receipt: reply.receipt?.id, at: Date.now() };
        d.note = '';
        await actions.openProject(project.id, { quiet: true });
        return true;
      } catch (error) {
        d.error = error.message;
        return false;
      } finally {
        d.saving = false;
        bus.tell('state');
      }
    },
  };
  return d;
}

// ---------- a line difference ----------

/** [{ t: ' ' | '+' | '-', text }] between two texts, by the longest common run of lines. */
export function lineDiff(before, after) {
  const a = String(before).split('\n'), b = String(after).split('\n');
  if (a.length * b.length > 4e6) return [...a.map((text) => ({ t: '-', text })), ...b.map((text) => ({ t: '+', text }))];
  const L = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { out.push({ t: ' ', text: a[i] }); i++; j++; }
    else if (j < b.length && (i >= a.length || L[i][j + 1] > L[i + 1][j])) { out.push({ t: '+', text: b[j] }); j++; }
    else { out.push({ t: '-', text: a[i] }); i++; }
  }
  return out;
}
