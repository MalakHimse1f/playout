// About the project: its name, the folder it lives in, and the repository the agents read.

import { h, prose, shortDir } from '../ui.js';
import { disclosure } from '../controls.js';
import { copyText, note, reflect, repaint, row, sectionBox } from './parts.js';

export function aboutSection(ctx) {
  const { el, body } = sectionBox({ id: 'about', title: 'About the project', file: 'playout.json', lead: 'What it is called, where its files live, and which code the agents may read.' });
  const draft = () => ctx.drafts().settings;

  const name = h('input.in', { data: { k: 'ab-name', block: 'name' }, attrs: { 'aria-label': 'Name', maxlength: 80 } });
  name.addEventListener('input', () => draft().set(['name'], name.value));
  const repo = h('input.in.mono', { spellcheck: false, data: { k: 'ab-repo', block: 'repo' }, attrs: { 'aria-label': 'Repository', placeholder: 'None. Use . for the project folder.' } });
  repo.addEventListener('input', () => draft().set(['repo'], repo.value.trim() || null));

  const folder = h('span.mono.sx-path');
  const copy = h('button.lk', { type: 'button', onclick: async () => { copy.textContent = (await copyText(folder.title)) ? 'Copied' : 'Could not copy'; setTimeout(() => { copy.textContent = 'Copy'; }, 1500); } }, 'Copy');
  const repoState = h('div.sx-under');

  body.append(
    row('Name', 'Shown in the app and written at the top of what agents produce.', name),
    row('Folder', 'Playout keeps everything in a .playout folder here, as plain files you can commit.', h('div.sx-inline', folder, copy)),
    row('Repository', 'The code research reads and build agents change. A path from the folder above, or a full path.', repo, repoState));

  let openRules = false;
  function sync() {
    const p = ctx.project();
    const now = draft().now;
    reflect(name, now.name);
    reflect(repo, now.repo ?? '');
    name.readOnly = repo.readOnly = ctx.readOnly();
    folder.title = p.dir ?? '';
    folder.textContent = shortDir(p.dir);
    const saved = draft().base.repo ?? null;
    const pending = (now.repo ?? null) !== saved;
    const rules = p.repoAgentsMd;
    repaint(repoState,
      pending ? h('small', 'Checked when you save.')
        : !saved ? note('No folder. Research says what it cannot know, and nothing can be built until one is set.', 'folder')
          : p.hasRepo ? h('small', 'Folder found.')
            : note('That folder does not exist. Research reads nothing until it does.', 'folder'),
      rules && !pending ? disclosure({ key: 'repo-rules', cls: 'sx-more', open: openRules, onToggle: (open) => { openRules = open; },
        summary: 'The repository has its own AGENTS.md: engineering’s rules for coding agents. Playout reads it and never writes it.',
        body: () => h('div.sx-quote', prose(rules)) }) : null);
  }

  return { id: 'about', el, body, sync };
}
