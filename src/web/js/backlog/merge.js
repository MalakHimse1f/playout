// Ready to merge (PL-047): a feature is built in its own work tree and branch (src/server/work-trees.js). Once the
// review finds it matches the spec, the owner copies instructions for another harness, or merges it back after a
// warning that Playout cannot see all other work.

import { api } from '../api.js';
import { copyText } from '../settings/parts.js';
import { clear, dialog, h, toast } from '../ui.js';

const WARNING = 'Playout cannot see all other work. If anything else is happening on this branch, in another agent, thread, harness or window, wait and merge later. Agents look for other work and threads before they merge.';

const targets = (tree) => [...new Set(tree.parts.map((p) => p.target ?? 'no branch'))].join(' and ');

/** The confirmation before anything merges: where it goes, and the warning. Resolves with the merge's reply or null. */
export function confirmMerge(s, tree) {
  return dialog({
    title: 'Merge back',
    sub: `${tree.branch} into ${targets(tree)}`,
    cls: 'mg-dlg',
    body: h('div.mg-b',
      h('dl.bl-facts', tree.parts.flatMap((p) => [h('dt', tree.parts.length > 1 ? `Merge ${p.label} into` : 'Merge into'), h('dd', h('b', p.target ?? 'No branch: name one in the project settings'))])),
      h('p.bl-warn-box', { data: { k: 'mg-warn' } }, h('i.bl-warn-m', '!'), h('span', h('b', 'Check first. '), WARNING)),
      h('p.dimmer', 'Your uncommitted changes are left as they are. If the merge would change them, or conflicts, nothing is merged.')),
    actions: [
      { label: 'Cancel' },
      { label: 'Confirm merge', primary: true, on: () => api.mergeBuild(s.project.id, s.feature.id) },
    ],
  });
}

/** On the Review page: where the work was built and, once it matches the spec, the two ways to bring it back. */
export function mergeBlock(vs, ctx) {
  const s = ctx.s;
  if (!vs.built || s.me?.owner === false) return null;
  const host = h('section.bl-rv-s.mg', { data: { k: 'merge' } });
  const paint = ({ workTree: tree, ready } = {}) => {
    if (!tree) return clear(host);
    const where = tree.parts.map((p) => h('code', { title: p.tree }, p.tree.split(/[\\/]/).pop()));
    const copy = h('button.btn', { type: 'button', data: { k: 'mg-copy' }, onclick: async () => toast((await copyText(tree.instructions)) ? 'Instructions copied' : 'Could not copy', { quiet: true }) }, 'Copy instructions');
    const merge = h('button.btn.pri', { type: 'button', data: { k: 'mg-merge' }, onclick: async () => {
      const done = await confirmMerge(s, tree);
      if (!done) return;
      toast(`Merged into ${done.merged.map((m) => m.target).join(' and ')}`);
      load();
    } }, 'Merge back');
    clear(host,
      h('h2', ready ? 'Ready to merge' : 'Built in its own work tree', h('em', tree.branch)),
      h('p.bl-p', ready ? [h('b', 'Done and reviewed. '), 'It matches the spec. '] : null,
        'Built in its own work tree ', where, '. Your branch and files were not touched.'),
      ready ? h('div.bl-act', merge, copy) : h('p.dimmer', 'Merge and instructions for another harness are offered once the review finds it matches the spec.'));
  };
  const load = () => api.workTree(s.project.id, s.feature.id).then(paint, () => clear(host));
  load();
  return host;
}
