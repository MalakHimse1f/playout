// Ready to merge (PL-047): a feature is built in its own work tree and branch (src/server/work-trees.js). Once the
// review finds it matches the spec, the owner copies instructions for another harness, or merges it back after a
// warning that Playout cannot see all other work. A build from the phone (PL-096) is merged or discarded through the
// same block, dialogs and words, from the project's Backlog (PL-154): only the calls behind them differ (`ops`).

import { api } from '../api.js';
import { copyText } from '../settings/parts.js';
import { clear, dialog, h, toast } from '../ui.js';
import { discardMergedWords, discardSub, mergeState, mergedWords } from './merge-words.js';

const WARNING = 'Playout cannot see all other work. If anything else is happening on this branch, in another agent, thread, harness or window, wait and merge later. Agents look for other work and threads before they merge.';

/** The calls behind the block and dialogs for a feature's build. */
export const featureOps = (s) => ({
  workTree: () => api.workTree(s.project.id, s.feature.id),
  merge: (seen) => api.mergeBuild(s.project.id, s.feature.id, seen),
  discardInfo: () => api.discardInfo(s.project.id, s.feature.id),
  discard: () => api.discardBuild(s.project.id, s.feature.id),
});

/** The same for a build of a backlog item from the phone, by its run id (PL-154). */
export const phoneOps = (run) => ({
  workTree: () => api.phoneMergeInfo(run),
  merge: (seen) => api.mergePhoneBuild(run, seen),
  discardInfo: () => api.phoneDiscardInfo(run),
  discard: () => api.discardPhoneBuild(run),
});

/** Said before Merge when the build's folder names no build or test command (PL-154). */
export const UNCHECKED = 'No checks ran. This folder names no build or test command, so only the agent\'s commits were checked. Look at the work before you merge it.';
const uncheckedBox = (k) => h('p.bl-warn-box', { data: { k } }, h('i.bl-warn-m', '!'), h('span', h('b', 'Not checked. '), UNCHECKED));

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

/** Which repositories are merged already and stay merged (PL-152), or nothing when none is. */
function mergedNote(words, k) {
  return words ? h('p.mg-merged', { data: { k } }, words) : null;
}

/** Where each repository goes, and which merged already. */
const factsOf = (tree) => tree.parts.flatMap((p) => (p.merged
  ? [h('dt', `${p.label} is merged into`), h('dd', h('b', p.merged.target), ` (${p.merged.sha}), stays merged`)]
  : [h('dt', tree.parts.length > 1 ? `Merge ${p.label} into` : 'Merge into'), h('dd', h('b', p.target ?? 'No branch: name one in the project settings'))]));

/**
 * The confirmation before anything merges: where it goes, the warning, and anything changed since the review.
 * Should the merge stop after some repositories merged, the dialog reads the work tree again and says which did, and
 * `onTree` hands the page the same facts (PL-152). Resolves with the merge's reply, { review: true } when the owner
 * asks for a new review, or null.
 */
export function confirmMerge(ops, tree, { onTree, unchecked = false } = {}) {
  const later = tree.unreviewed?.length > 0;
  const facts = h('dl.bl-facts', { data: { k: 'mg-facts' } }, factsOf(tree));
  const merge = async () => {
    try {
      return await ops.merge(later ? tree.seen : null);
    } catch (error) {
      const now = (await ops.workTree().catch(() => null))?.workTree;
      if (now) {
        clear(facts, factsOf(now));
        onTree?.(now);
      }
      throw error;
    }
  };
  return dialog({
    title: 'Merge back',
    sub: `${tree.branch} into ${targets(tree)}`,
    cls: 'mg-dlg',
    body: h('div.mg-b',
      facts,
      unchecked ? uncheckedBox('mg-unchecked-dlg') : null,
      later ? laterBlock(tree) : null,
      h('p.bl-warn-box', { data: { k: 'mg-warn' } }, h('i.bl-warn-m', '!'), h('span', h('b', 'Check first. '), WARNING)),
      h('p.dimmer', 'Your uncommitted changes are left as they are. If the merge would change them, or conflicts, ', tree.parts.length > 1 ? 'that repository is not merged, and the ones merged before it stay merged.' : 'nothing is merged.')),
    actions: [
      { label: 'Cancel' },
      ...(later ? [{ label: 'Review again', on: () => ({ review: true }) }] : []),
      { label: later ? 'Merge with these changes' : 'Confirm merge', primary: true, on: merge },
    ],
  });
}

/** The work trees by folder name, "a and b", each with its whole path on hover. */
const treesOf = (parts) => parts.flatMap((p, i) => [i ? ' and ' : null, h('code', { title: p.tree }, p.tree.split(/[\\/]/).pop())]);

const commitsN = (n) => `${n} commit${n === 1 ? '' : 's'}`;

/**
 * The commits deleting the branch takes with it (PL-151): those no other branch has, counted in each repository.
 * Without a count (git could not tell), it is said as before, without a number.
 */
function commitsOf(parts, partly) {
  if (!parts.length || parts.some((p) => typeof p.commits !== 'number')) return partly ? ' with every commit on it that is not merged.' : ' with every commit on it.';
  const total = parts.reduce((n, p) => n + p.commits, 0);
  if (!total) return ', which has no commits of its own.';
  const each = parts.length > 1 ? ` (${parts.filter((p) => p.commits).map((p) => `${p.label}: ${p.commits}`).join(', ')})` : '';
  return [' with ', h('b', { data: { k: 'dc-commits' } }, commitsN(total)), ` no other branch has${each}.`];
}

/**
 * The confirmation before a work tree is discarded (PL-093): what goes, and the build's uncommitted files it loses. A
 * work tree with changes made outside Playout is refused, and the dialog says why. Resolves with the reply or null.
 */
export async function confirmDiscard(ops, tree) {
  // Read when the dialog opens, not with the page: it looks through the work tree (PL-093).
  const discard = (await ops.discardInfo()).discard ?? {};
  const { parts = [], why = null } = discard;
  // What is merged as the record says now, not as the page last read it (PL-152).
  const state = discard.merged ? { merged: discard.merged, rest: discard.rest ?? [] } : mergeState(tree.parts);
  const lost = parts.flatMap((p) => p.changes.map((file) => (parts.length > 1 ? `${p.label}: ${file}` : file)));
  const left = tree.parts.filter((p) => !p.removed);
  return dialog({
    title: 'Discard work tree',
    sub: discardSub(tree.branch, state),
    cls: 'mg-dlg',
    body: h('div.mg-b',
      h('p.bl-p', left.length ? [`Removes the work tree${left.length > 1 ? 's' : ''} `, treesOf(left), ' and the branch '] : 'Removes the branch ',
        h('code', tree.branch), commitsOf(parts, state.merged.length > 0), ' Your folder, branch and files are not touched.'),
      mergedNote(discardMergedWords(state), 'dc-merged'),
      why ? h('p.bl-warn-box', { data: { k: 'dc-why' } }, h('i.bl-warn-m', '!'), h('span', why))
        : lost.length ? h('div', { data: { k: 'dc-lost' } }, h('p', h('b', `The build's uncommitted changes are lost too (${lost.length}):`)), h('ul', lost.map((file) => h('li', h('code', file)))))
          : h('p.dimmer', 'The work tree has no uncommitted changes.')),
    actions: [
      { label: 'Cancel' },
      ...(why ? [] : [{ label: 'Discard', primary: true, on: () => ops.discard() }]),
    ],
  });
}

/**
 * Where the work was built and, once it is ready, the ways to bring it back: Merge back, Copy instructions and Discard.
 * `ready(info)` says why it is ready, `waiting(info)` why not yet; `onReview` is the dialog's Review again, and
 * `onDone` is told once a Merge back or a Discard went through.
 */
function workTreeBlock(ops, { k = 'merge', cls = 'section.bl-rv-s.mg', ready: readyWords, waiting, onReview, onDone } = {}) {
  const host = h(`${cls}`, { data: { k } });
  const paint = (info = {}) => {
    const { workTree: tree, ready } = info;
    if (!tree) return clear(host, waiting?.(info) ?? []);
    const where = treesOf(tree.parts);
    const copy = h('button.btn', { type: 'button', data: { k: 'mg-copy' }, onclick: async () => toast((await copyText(tree.instructions)) ? 'Instructions copied' : 'Could not copy', { quiet: true }) }, 'Copy instructions');
    const merge = h('button.btn.pri', { type: 'button', data: { k: 'mg-merge' }, onclick: async () => {
      // As it is now: anything edited since the page loaded is named in the dialog.
      const done = await confirmMerge(ops, (await ops.workTree().catch(() => null))?.workTree ?? tree, { unchecked: info.unchecked, onTree: (now) => paint({ ...info, workTree: now }) });
      if (!done) return;
      if (done.review) return onReview?.();
      toast(`Merged into ${[...new Set(done.merged.map((m) => m.target))].join(' and ')}${done.left?.length ? `. Edits made during the merge are kept in ${done.left.map((l) => l.tree).join(' and ')}` : ''}`);
      load();
      onDone?.();
    } }, 'Merge back');
    const discard = h('button.btn', { type: 'button', data: { k: 'mg-discard' }, onclick: async () => {
      const done = await confirmDiscard(ops, tree).catch((error) => { toast(error.message); return null; });
      if (!done) return;
      toast(`Discarded ${tree.branch}`);
      load();
      onDone?.();
    } }, 'Discard');
    // A part removed outside Playout (PL-151): only the discard is offered; the next build replaces it whole.
    if (tree.removed) {
      const gone = treesOf(tree.parts.filter((p) => p.removed));
      return clear(host,
        h('h2', 'Work tree partly removed', h('em', tree.branch)),
        h('p.bl-warn-box', { data: { k: 'mg-removed' } }, h('i.bl-warn-m', '!'), h('span', h('b', 'Removed outside Playout: '), gone, '. Discard to remove what is left and its branch, or build again to replace the whole work tree.')),
        h('div.bl-act', discard));
    }
    clear(host,
      h('h2', ready ? 'Ready to merge' : 'Built in its own work tree', h('em', tree.branch)),
      h('p.bl-p', ready ? readyWords(info) : null,
        'Built in its own work tree ', where, '. Your branch and files were not touched.'),
      ready && info.unchecked ? uncheckedBox('mg-unchecked') : null,
      mergedNote(mergedWords(mergeState(tree.parts)), 'mg-partial'),
      ready ? h('div.bl-act', merge, copy, discard) : [waiting(info), h('div.bl-act', discard)]);
  };
  const load = () => ops.workTree().then(paint, () => clear(host));
  load();
  return host;
}

/** On the Review page: where the work was built and, once it matches the spec, the two ways to bring it back. */
export function mergeBlock(vs, ctx) {
  const s = ctx.s;
  if (!vs.built || s.me?.owner === false) return null;
  return workTreeBlock(featureOps(s), {
    ready: () => [h('b', 'Done and reviewed. '), 'It matches the spec. '],
    waiting: (info) => (info.workTree ? h('p.dimmer', 'Merge and instructions for another harness are offered once the review finds it matches the spec.') : []),
    onReview: () => ctx.review(),
  });
}

/**
 * A build of a backlog item from the phone, on the project's Backlog at the Mac (PL-154): the same Ready to merge,
 * Copy instructions, Merge back and Discard as a feature's Review. Owner only: the server refuses anyone else.
 * `onDone`: a Merge back or a Discard went through, so the page reads its builds again and this one leaves the list.
 */
export function phoneBuildBlock(build, { onDone } = {}) {
  return workTreeBlock(phoneOps(build.id), {
    onDone,
    k: `pb-${build.id}`,
    cls: 'div.mg.pj-pb',
    ready: (info) => [h('b', 'Built from the phone. '), info.unchecked ? 'It has no review. ' : `It has no review. ${info.checked ?? ''} `],
    // Not ready: why, and a build from before PL-096 with no work tree record is left to a person, said so (PL-154).
    waiting: (info) => (info.needsPerson
      ? h('p.bl-warn-box', { data: { k: 'pb-person' } }, h('i.bl-warn-m', '!'), h('span', h('b', 'Needs a person. '), info.needsPerson))
      : info.why ? h('p.dimmer', { data: { k: 'pb-why' } }, `${info.why[0].toUpperCase()}${info.why.slice(1).replace(/\.$/, '')}.`) : []),
  });
}
