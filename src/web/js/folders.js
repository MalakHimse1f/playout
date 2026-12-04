// The code folders of a project, each with a label: the list a person edits when making a project and later in
// its settings. A row is a label, where the folder is, and a remove button. Typing a path into a row without a
// label fills the label with the folder's name until the person writes their own.

import { MAX_FOLDERS, lastName } from '/core/folders.js';
import { h, icon } from './ui.js';

/**
 * @param {{ folders?: Array<{ label: string, path: string }>, onChange?: (list: Array<{ label: string, path: string }>) => void,
 *   note?: (folder: { label: string, path: string }, i: number) => Node|null, empty?: string, readOnly?: boolean,
 *   placeholder?: string }} options
 * @returns {{ el: HTMLElement, value: () => Array<{ label: string, path: string }>, set: (list) => void,
 *   refresh: () => void, field: (i: number, which: 'label'|'path') => HTMLElement|null }}
 */
export function folderEditor({ folders = [], onChange = () => {}, note = () => null, empty = 'No folder yet.', readOnly = false, placeholder = 'C:\\code\\habit-tracker' } = {}) {
  let list = folders.map(({ label, path }) => ({ label, path, auto: false }));
  let locked = readOnly;
  const rows = h('div.fo-rows');
  const head = h('div.fo-h', { attrs: { 'aria-hidden': 'true' } }, h('span', 'Label'), h('span', 'Full path'));
  const add = h('button.btn.sm.fo-add', { type: 'button', data: { k: 'fo-add' }, onclick: () => {
    list.push({ label: '', path: '', auto: true });
    paint();
    tell();
    field(list.length - 1, 'path')?.focus();
  } }, icon('plus'), 'Add a folder');
  const el = h('div.fo', head, rows, add);

  const value = () => list.map(({ label, path }) => ({ label: label.trim(), path: path.trim() }));
  const tell = () => onChange(value());

  // An empty label suggests the folder's own name, never another row's label.
  const hint = (where) => (/^\.+$/.test(lastName(where)) ? '' : lastName(where).slice(0, 40)) || 'web app';

  function paint() {
    head.hidden = !list.length;
    add.hidden = locked || list.length >= MAX_FOLDERS;
    if (!list.length) return rows.replaceChildren(h('p.fo-empty', empty));
    rows.replaceChildren(...list.map((folder, i) => {
      const n = i + 1;
      const label = h('input.in.fo-label', {
        value: folder.label, readOnly: locked, spellcheck: false,
        data: { k: `fo-label-${i}`, block: `folder:${i}:label` },
        attrs: { maxlength: 40, placeholder: hint(folder.path), 'aria-label': `Label of folder ${n}` },
      });
      const path = h('input.in.mono.fo-path', {
        value: folder.path, readOnly: locked, spellcheck: false,
        data: { k: `fo-path-${i}`, block: `folder:${i}:path` },
        attrs: { placeholder, 'aria-label': `Full path of folder ${n}`, autocapitalize: 'off' },
      });
      const status = h('div.fo-note');
      label.addEventListener('input', () => { folder.label = label.value; folder.auto = !label.value.trim(); tell(); });
      path.addEventListener('input', () => {
        folder.path = path.value.replace(/^"(.*)"$/, '$1');
        label.placeholder = hint(folder.path);
        if (folder.auto || !folder.label.trim()) {
          folder.label = lastName(folder.path).slice(0, 40);
          folder.auto = true;
          label.value = folder.label;
        }
        tell();
      });
      const remove = h('button.icon-btn.fo-x', {
        type: 'button', hidden: locked, data: { k: `fo-x-${i}` },
        attrs: { 'aria-label': `Remove folder ${n}${folder.label ? ` (${folder.label})` : ''}` },
        onclick: () => {
          list.splice(i, 1);
          paint();
          tell();
          (field(Math.min(i, list.length - 1), 'path') ?? add).focus();
        },
      }, icon('x'));
      const row = h('div.fo-row', { style: { '--i': Math.min(i, 8) } }, label, path, remove, status);
      const said = note(value()[i], i);
      if (said) status.append(said);
      status.hidden = !said;
      return row;
    }));
  }

  function field(i, which) {
    return rows.querySelector(`[data-k="fo-${which}-${i}"]`);
  }

  paint();
  return {
    el,
    value,
    /** Shows a new list, unless it is the one shown (so typing is never interrupted). */
    set(next, { readOnly: ro = locked } = {}) {
      const same = JSON.stringify(next.map(({ label, path }) => [label, path])) === JSON.stringify(value().map(({ label, path }) => [label, path]));
      if (same && ro === locked) return;
      locked = ro;
      list = next.map(({ label, path }) => ({ label, path, auto: false }));
      paint();
    },
    /** Paints the notes under each row again. */
    refresh() {
      rows.querySelectorAll('.fo-row').forEach((row, i) => {
        const status = row.querySelector('.fo-note');
        const said = note(value()[i], i);
        status.replaceChildren(...(said ? [said] : []));
        status.hidden = !said;
      });
    },
    field,
  };
}
