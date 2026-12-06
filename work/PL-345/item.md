# PL-345: A review after a merged part's work tree is gone runs folder checks in the wrong place

Bug
Category: Moderate bugs
Parent: PL-152
Serves: Better tools
Changes: flow review

## Current behavior

Found by the PL-152 run and review (2026-12-06). A review run after a merged part's work tree is gone builds the folder list without that repository. If it held the first folder, the checks run the first folder's commands in the wrong place and skip the other folder's own commands (`folderChecks` in `src/server/checks.js`).

## Desired behavior

Each folder's checks run in that folder's own tree, and a folder whose merged part is gone is skipped with a note.

## Definition of done

```gherkin
Scenario: Review after the first part merged and its tree was removed
  Given app merged and its work tree was removed, server did not merge
  When a review runs
  Then server's own checks run in server's tree and the review notes app is merged
```
