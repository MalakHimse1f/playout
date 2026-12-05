# PL-094: Merge back includes edits made after the review

Bug

## Current behavior

Merge commits anything uncommitted in the work tree as changes from the review, including edits another harness made after the review passed. Found by the PL-047 run and review, 2026-12-05.

## Desired behavior

Merge back only merges what the review saw; later edits are named and need another review or an explicit confirmation.

## Definition of done

```gherkin
Scenario: Edits after the review are not merged silently
  Given a feature is ready to merge
  And another harness edits its work tree afterwards
  When the owner chooses Merge back
  Then Playout names the unreviewed changes before merging anything
```
