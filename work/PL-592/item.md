# PL-592: Merging a feature branch that edits BACKLOG.md is still refused because of the phone builds' uncommitted statuses

Bug
Category: Moderate bugs
Parent: PL-418
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-418 run and review of PR #7 (2026-12-08). PL-418 sets aside the statuses phone builds wrote in the owner's `BACKLOG.md` only when a phone build's branch is merged back. Merging a feature's work tree whose branch also edits `BACKLOG.md` takes another path and is still refused with "Entry 'BACKLOG.md' not uptodate. Cannot merge."

## Desired behavior

Every merge back sets aside the statuses Playout's builds wrote, merges, and puts them back, as a phone build's merge does.

## Definition of done

```gherkin
Scenario: Feature branch edits BACKLOG.md
  Given the owner's BACKLOG.md has a status a phone build wrote, uncommitted
  And a feature's branch also edits BACKLOG.md
  When the owner merges the feature back
  Then the merge goes ahead
  And the build's status is still in BACKLOG.md, uncommitted
```
