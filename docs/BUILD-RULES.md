# Build rules: commits, stops and clean-up

What Playout does with the project's repository when a person sends work orders to be built. The code that
follows these rules is `src/server/repo-guard.js` (git) and `runBuild` in `src/server/build.js` (when each rule
applies). `test/server/build-safety.test.js` proves them on temporary repositories, a dirty one included.
`test/server/folders.test.js` proves them for a project with several code folders.

## Its own work tree (PL-047)

Every build of a feature works in its own Git work tree and branch, `playout/<feature>-<time>`, made from the
repository's last commit under `$PLAYOUT_HOME/builds/trees` (`src/server/work-trees.js`). The rules below hold in
that work tree: "the branch" is the build's branch, never the person's. The person's folder, branch, files and
uncommitted changes are not touched, and uncommitted changes are not in the build. The feature keeps its work tree
for its later builds, the review and the fix rounds, until it is merged.

A new work tree has none of the files git ignores, such as `node_modules` or `.env` (PL-092). A folder's setup
command, `checks.setup` for the first folder and `checks.folders.<label>.setup` for another (Setup in Checks), runs
in that folder of the work tree before the agent starts, with `PLAYOUT_OWNER_DIR` set to the person's own folder so
a script can install, link or copy what the checks need. It runs once per work tree, and again when the command
changes or last failed; a failure stops the build. The build note names the command it ran, or says that no setup
command is set. Playout links and copies nothing itself, so nothing (a `.env` included) reaches the work tree unless
the person's command puts it there. Builds from the phone run the same command in their work tree.

Once the review finds the slice matches the spec, the Review page shows Ready to merge with two actions: Copy
instructions (the work tree, its branch, where it merges and what to check first, for another harness) and Merge.
Merge warns that Playout cannot see all other work and waits for a confirmation. The target branch is the
project's "Merge into" setting, else the branch the folder was on when the build started. The target is brought
into the work tree first, so a conflict stays there and nothing is merged; the target then only moves forward, and
where it is checked out git refuses rather than change the person's uncommitted files. After the merge the work
tree and its branch are removed. Nothing is pushed.

Merge brings back only what the review saw. Each review pass records the work tree as it looked (commits,
uncommitted and untracked files). Anything changed in the work tree since then, by another harness, agent or person,
is listed by file in the merge confirmation; it merges only after a new review, or once the owner confirms those
changes as shown.

Discard (PL-093), beside Merge and on a work tree not yet reviewed, removes the feature's work trees and branch
without merging, after a confirmation that names the build's uncommitted files it loses. Only the paths and branch
Playout recorded for the feature are removed, never the person's folder. It goes ahead only when the work tree,
commits included, is as Playout's last build, review or merge left it; anything changed since refuses the discard
and names the files, and so does a work tree Playout cannot reach. When a part of a work tree was removed by hand, the next build removes the rest and its branch before it makes
a new one. A deleted feature (its record gone from the folder and from every branch but `playout/` ones) loses its
work tree at the next build in the project.

## A project with several code folders

A project can have several code folders, each with a label (the app and its API, say). Every rule below holds
in each folder's repository on its own.

- Each repository gets its own check before the build, its own snapshot of the person's changes, its own
  commits and its own clean-up after a stop. Commits and the build's report name the folder by its label.
- Folders in the same repository share it: that repository is checked, committed and cleaned up once.
- A folder that is not under git is still built in. The build dialog names that folder and says nothing in it
  is committed or put back. The other folders keep their git rules.
- If any folder's repository cannot be used (another build there, a merge in progress), the build does not
  start in any folder.
- If one folder cannot be cleaned up after a stop, the others still are, and the report names the folder that
  failed.
- Agents may change the attached folders and nothing else. Playout keeps its own files in the first folder only.

## Whose repository

1. Playout uses git only when the build folder is the root of its own repository, a repository that lives
   inside the project folder, or a larger repository that has the folder's files committed (a package of a
   monorepo). The build's work tree is then of the whole larger repository, and agents work in the folder's place
   inside it. A folder that merely sits somewhere inside another repository that has none of its files committed
   (a home folder kept in git, say) is treated as not under git. So is one inside a repository whose top is the
   person's home folder, or a folder that holds it, whatever that repository has committed.
2. Without git, agents still build, but nothing is committed, and a stop cannot put files back. The build
   dialog says so before anything starts, and that nothing keeps a copy of the person's own changes.
   When git refuses the project's own repository because another user account owns it, that is not "without
   git": the build does not start, so the person's changes are never left unsaved.
3. One build at a time per repository. A build does not start while git is in the middle of a merge, rebase,
   cherry-pick or revert, has conflicted files, or has no commit yet.

## Before the first agent starts

4. Playout notes the branch and its last commit.
5. Every file that has uncommitted changes (changed, staged, or new and not ignored) is the person's. Playout
   saves a snapshot of them under `refs/playout/before/...` and changes nothing in the working tree or the index.
6. Playout's own folder (`.playout`) is never committed, saved or put back by a build.

## While it builds

7. Agents are told to leave their changes in the working tree and leave commits, branches, pushes and pull
   requests alone.
8. Everything that changes in the working tree during a build, and that git does not ignore, counts as the
   agents' work. Do not edit the repository while a build runs.
9. When every work order of a step is done and its checks pass, Playout makes one commit on the current branch
   with what changed since the last commit: author "Playout", message "Playout: " and the work orders.
   It is not signed, runs no hooks, and moves nothing else.
10. A person's files are never in a Playout commit. If an agent changes one of them, that change stays
    uncommitted beside the person's own.
11. Playout never pushes, amends, rebases, resets, switches branches or deletes a branch.
12. If the branch moved during the build (someone committed), Playout does not commit and leaves the work in the
    working tree.

## When a step stops on its own

13. A question, a failed check or a failed agent stops the build. That step's changes stay in the working tree,
    uncommitted, for a person to look at. Earlier steps stay committed.

## Fix rounds after a build

A review can send a missed scenario or a failed check back to a builder, on its own after a build or when a
person asks (docs/ARCHITECTURE.md, review.js).

- A fix round is one build call with the same rules as rule 7: the agent leaves its changes in the working tree.
- Playout does not commit after a fix round. Its changes stay uncommitted for the next build or a person.
- Stopping the review ends the agent of the round and starts nothing further. The round's changes are left in the
  working tree as they are; nothing is saved to a branch or put back.

## When a person stops a build

14. A stop does not end the work at once. The build reads "Cleaning up" until every step below is done.
15. Every agent is ended and Playout waits until each one has exited.
16. The whole working tree, as it is at that moment, is saved as one commit on a new branch
    `playout/stopped-<feature>-<time>`. Nothing is pushed.
17. Each file the agents changed since the last commit is put back as it was then; files they added are
    deleted. Files they deleted come back. The person's own changes come back exactly as they were, byte for
    byte: Playout keeps their files as they were at the start, so git's line-ending rules (core.autocrlf,
    .gitattributes) cannot rewrite them. Other files come back as git itself would check them out.
18. Playout then checks that the working tree reads as the last commit plus the person's changes again, and
    reports any file that does not.
19. Ignored files (build output, dependencies) are left as they are.
20. If the branch moved during the build, nothing is put back: the work is saved on the branch and left in place.

## Getting the work back

- Unfinished work of a stopped build: `git switch playout/stopped-...` to look at it, or
  `git checkout playout/stopped-... -- <file>` to take one file.
- Uncommitted changes as they were before a build: `git for-each-ref refs/playout/before` lists the snapshots;
  `git checkout <ref> -- <file>` takes a file back.
- Finished steps are ordinary commits on the build's branch, in its work tree until it is merged.
