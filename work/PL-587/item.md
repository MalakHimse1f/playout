# PL-587: Unlinking a view whose folder label the project no longer has leaves its question file marked as Playout's view

Bug
Category: Moderate bugs
Parent: PL-385
Serves: Better tools
Changes: Decide/linked questions

## Current behavior

Found by the PL-385 run and review of PR #6 (2026-12-08). Since PL-385 a dropped record link gives its question file back to its item. When the link names a folder label the project no longer has, Playout cannot tell which folder holds the file, so unlinking it leaves the D-NN file marked `Authority: record` with nothing linking it.

## Desired behavior

Playout finds the file through the label's history in the settings log and gives it back, or, when it cannot, shows the file in Decide as an orphan view the owner can release.

## Definition of done

```gherkin
Scenario: Label gone
  Given a decision linked with authority record to D-01 under a folder label the project has since removed
  When the owner unlinks it
  Then D-01 is Open again and no longer marked as Playout's view, or Decide shows it as an orphan view with a way to release it
```
