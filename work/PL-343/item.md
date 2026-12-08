# PL-343: A fast-forward in the owner's folder can change files while the branch stays put

Bug
Category: Serious bugs
Parent: PL-152
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-152 run and review (2026-12-06). When the target branch is checked out in the owner's folder, the fast-forward runs there. If git updates the files and then cannot move the branch (for example a ref lock), the owner's folder could be left changed while main did not move. Not yet reproduced; check it first.

Reproduced 2026-12-08 with git 2.47: with `refs/heads/main.lock` present, `git merge --ff-only` wrote the build's files and staged them in the owner's folder, then failed to lock the ref, so main stayed put.

## Desired behavior

A merge into a checked-out branch either moves the branch and the files together or leaves both as they were.

Decided 2026-12-08 by the orchestrator for Lane (Lane may change it): where the target is checked out, Playout moves the branch first (a compare-and-swap `git update-ref`, which refuses a held ref before anything changes) and then brings the files along with git's two-tree merge (`git read-tree -m -u`, the same merge git's fast-forward makes). If the files cannot follow, the branch is moved back. The owner's `post-merge` hook still runs after a merge, through `git hook run`. The reflog line reads "Playout: merged <branch>" instead of git's "Fast-forward", and ORIG_HEAD is no longer set.

## Definition of done

```gherkin
Scenario: Ref lock during the fast-forward
  Given main is checked out in the owner's folder and its ref is locked
  When the owner merges back
  Then the owner's files and main are both unchanged and the refusal says main is busy
```
