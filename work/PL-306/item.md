# PL-306: A line report a builder writes during a build never reaches Playout

Bug
Category: Moderate bugs
Parent: PL-034
Serves: Better tools
Changes: flow line reports

## Current behavior

Found by the PL-034 run and review (2026-12-06). Builds run in the feature's own work tree (PL-047), so a line report a builder writes lands in the work tree's `.playout/reports`. Playout reads reports only from the owner's folder, so the report never shows in the Reports list, and Stop saves it to the stopped branch and removes it. The `.playout` exclusion is worked out from the owner's folder, so in a work tree build `.playout` is committed, saved and put back.

## Desired behavior

A report a builder writes in a work tree reaches the owner's Reports list, and `.playout` is never committed or saved with a build.

## Definition of done

```gherkin
Scenario: A builder reports a wrong line
  Given a builder writes a line report during a work tree build
  When the owner opens Reports
  Then the report is listed
  And the stopped or merged branch has no .playout files
```
