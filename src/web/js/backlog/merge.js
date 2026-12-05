// Ready to merge (PL-047): a feature is built in its own work tree and branch (src/server/work-trees.js). Once the
// review finds it matches the spec, the owner copies instructions for another harness, or merges it back after a
// warning that Playout cannot see all other work.

import { api } from '../api.js';
import { copyText } from '../settings/parts.js';
import { clear, dialog, h, toast } from '../ui.js';

const WARNING = 'Playout cannot see all other work. If anything else is happening on this branch, in another agent, thread, harness or window, wait and merge later. Agents look for other work and threads before they merge.';

const targets = (tree) => [...new Set(tree.parts.map((p) => p.target ?? 'no branch'))].join(' and ');

/** Edits made after the review passed, by file (PL-094): the review did not see them. */
function laterBlock(tree) {
  const many = tree.unreviewed.length > 1;
  return h('div.bl-warn-box.mg-later', { data: { k: 'mg-later' } },
    h('i.bl-warn-m', '!'),
    h('div',
      h('p', h('b', 'Changed since the review. '), 'Another harness, agent or person edited these after the review passed. The review did not see them.'),
      h('ul.bl-ul', tree.unreviewed.flatMap((u) => (u.files
        ? u.files.map((f) => h('li', many ? `${u.label}: ` : null, h('code', f)))
        : [h('li', many ? `${u.label}: ` : null, 'Playout has no record of what the review saw here.')]))),
      h('p.dimmer', 'Review it again, or merge them with the rest.')));
}

/**
 * The confirmation before anything merges: where it goes, the warning, and anything changed since the review.
 * Resolves with the merge's reply, { review: true } when the owner asks for a new review, or null.
 */
export function confirmMerge(s, tree) {
  const later = tree.unreviewed?.length > 0;
  return dialog({
    title: 'Merge back',
    sub: `${tree.branch} into ${targets(tree)}`,
    cls: 'mg-dlg',
    body: h('div.mg-b',
      h('dl.bl-facts', tree.parts.flatMap((p) => [h('dt', tree.parts.length > 1 ? `Merge ${p.label} into` : 'Merge into'), h('dd', h('b', p.target ?? 'No branch: name one in the project settings'))])),
      later ? laterBlock(tree) : null,
      h('p.bl-warn-box', { data: { k: 'mg-warn' } }, h('i.bl-warn-m', '!'), h('span', h('b', 'Check first. '), WARNING)),
      h('p.dimmer', 'Your uncommitted changes are left as they are. If the merge would change them, or conflicts, nothing is merged.')),
    actions: [
      { label: 'Cancel' },
      ...(later ? [{ label: 'Review again', on: () => ({ review: true }) }] : []),
      { label: later ? 'Merge with these changes' : 'Confirm merge', primary: true, on: () => api.mergeBuild(s.project.id, s.feature.id, later ? tree.seen : null) },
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
      // As it is now: anything edited since the page loaded is named in the dialog.
      const done = await confirmMerge(s, (await api.workTree(s.project.id, s.feature.id).catch(() => null))?.workTree ?? tree);
      if (!done) return;
      if (done.review) return ctx.review();
      toast(`Merged into ${done.merged.map((m) => m.target).join(' and ')}${done.left?.length ? `. Edits made during the merge are kept in ${done.left.map((l) => l.tree).join(' and ')}` : ''}`);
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
