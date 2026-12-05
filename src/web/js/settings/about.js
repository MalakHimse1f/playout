// About the project: its name, the folder it lives in, and the code folders agents read and change.

import { labelOf, storedFolders, usesRepo } from '/core/folders.js';
import { h, prose, shortDir } from '../ui.js';
import { disclosure } from '../controls.js';
import { folderEditor } from '../folders.js';
import { followRenames } from './model.js';
import { copyText, note, reflect, repaint, row, sectionBox } from './parts.js';

/** The folders as the editor shows them. An older project's one folder shows under its own name. */
const shown = (settings, dir) => storedFolders(settings).map((f) => ({ label: usesRepo(settings) ? labelOf(f, dir) : f.label, path: f.path }));

export function aboutSection(ctx) {
  const { el, body } = sectionBox({ id: 'about', title: 'About the project', file: 'playout.json', lead: 'What it is called, where its files live, and which code the agents may read and change.' });
  const draft = () => ctx.drafts().settings;

  const name = h('input.in', { data: { k: 'ab-name', block: 'name' }, attrs: { 'aria-label': 'Name', maxlength: 80 } });
  name.addEventListener('input', () => draft().set(['name'], name.value));

  const folder = h('span.mono.sx-path');
  const copy = h('button.lk', { type: 'button', onclick: async () => { copy.textContent = (await copyText(folder.title)) ? 'Copied' : 'Could not copy'; setTimeout(() => { copy.textContent = 'Copy'; }, 1500); } }, 'Copy');

  // What the server last read of each folder, by the path as playout.json writes it.
  const saved = (path) => ctx.project().folders?.find((f) => f.path === path);
  const isNew = (path) => !storedFolders(draft().base).some((f) => f.path === path);
  const folders = folderEditor({
    folders: shown(draft().now, ctx.project().dir),
    empty: 'No folder. Research says what it cannot know, and nothing can be built until there is one.',
    placeholder: 'C:\\code\\habit-tracker',
    onChange: (list) => {
      // A renamed folder keeps its own check commands (PL-029).
      const byFolder = draft().now.checks?.folders;
      const moved = followRenames(shown(draft().now, ctx.project().dir), list, byFolder);
      // Saved the current way: "folders" with a label each. An older project's "repo" goes.
      draft().edit((set) => {
        set(['folders'], list);
        if (usesRepo(draft().base)) set(['repo'], undefined);
        if (moved !== byFolder) set(['checks', 'folders'], moved);
      });
      folders.refresh();
    },
    note: (f) => {
      if (!f.path) return null;
      if (isNew(f.path)) return h('small', 'Checked when you save.');
      const known = saved(f.path);
      if (known && !known.found) return note('That folder is not there. Agents skip it until it is.', 'folder');
      return f.path === '.' ? h('small', 'The project folder above.') : null;
    },
  });
  folders.el.dataset.block = 'folders';
  const rules = h('div.sx-under');

  // Where a finished build merges back (PL-047). Empty: the branch the folder was on when the build started.
  const target = h('input.in.mono', { spellcheck: false, data: { k: 'ab-merge', block: 'merge_target' }, attrs: { 'aria-label': 'Merge into', placeholder: 'The branch the folder was on', autocapitalize: 'off' } });
  target.addEventListener('input', () => draft().set(['merge_target'], target.value.trim() || undefined));

  body.append(
    row('Name', 'Shown in the app and written at the top of what agents produce.', name),
    row('Folder', 'Playout keeps everything in a .playout folder here, as plain files you can commit.', h('div.sx-inline', folder, copy)),
    row('Code folders', 'Where the product’s code is: research reads these folders and build agents change them, nothing else. The label tells people and agents which is which. Use a full path, or one from the folder above.', folders.el, rules),
    row('Merge into', 'Every build works in its own work tree and branch. Once reviewed, it merges back into this branch. Leave it empty for the branch the folder was on when the build started.', target));

  const openRules = new Set();
  function sync() {
    const p = ctx.project();
    const now = draft().now;
    reflect(name, now.name);
    name.readOnly = ctx.readOnly();
    reflect(target, now.merge_target);
    target.readOnly = ctx.readOnly();
    folders.set(shown(now, p.dir), { readOnly: ctx.readOnly() });
    folders.refresh();
    folder.title = p.dir ?? '';
    folder.textContent = shortDir(p.dir);
    // A folder's own AGENTS.md: engineering's rules for agents there. Playout reads it and never writes it.
    const pending = JSON.stringify(storedFolders(now)) !== JSON.stringify(storedFolders(draft().base));
    const many = (p.folders ?? []).length > 1;
    repaint(rules, pending ? null : (p.folders ?? []).filter((f) => f.agentsMd).map((f) => disclosure({
      key: `repo-rules-${f.label}`, cls: 'sx-more', open: openRules.has(f.label),
      onToggle: (open) => { if (open) openRules.add(f.label); else openRules.delete(f.label); },
      summary: many ? `${f.label} has its own AGENTS.md: engineering’s rules for coding agents there. Playout reads it and never writes it.`
        : 'The repository has its own AGENTS.md: engineering’s rules for coding agents. Playout reads it and never writes it.',
      body: () => h('div.sx-quote', prose(f.agentsMd)),
    })));
  }

  return { id: 'about', el, body, sync };
}
