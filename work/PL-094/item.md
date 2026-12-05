# PL-094: Merge back includes edits made after the review

Bug

## Current behavior

Merge commits anything uncommitted in the work tree as changes from the review, including edits another harness made after the review passed. Found by the PL-047 run and review, 2026-12-05.

## Desired behavior

Merge back only merges what the review saw; later edits are named and need another review or an explicit confirmation.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): at the end of every review pass Playout records each work tree as one Git tree hash (commits, uncommitted and untracked files, through a temporary index, so the work tree and branch are left alone) in the feature's work-tree.json. Merge back compares the work tree with it. If anything changed, the merge dialog lists the changed files under "Changed since the review" and offers Review again or Merge with these changes; the server refuses a merge unless the confirmation names the work tree exactly as shown, so an edit after the dialog opened needs a new confirmation. Every work tree is looked at before any merges, and the merge commits exactly the trees it looked at (`git commit-tree`), never the work tree read again; anything that lands during the merge is named and nothing is merged, and the work tree is removed without --force, so a late edit is kept, never deleted. A work tree reviewed before this change has no record, so the dialog says so and asks the same confirmation. Chosen over committing the work tree at review time, because it changes nothing in the work tree and keeps the check in one place (work-trees.js).

## Definition of done

```gherkin
Scenario: Edits after the review are not merged silently
  Given a feature is ready to merge
  And another harness edits its work tree afterwards
  When the owner chooses Merge back
  Then Playout names the unreviewed changes before merging anything
```
