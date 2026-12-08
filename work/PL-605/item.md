# PL-605: Pinned profile lines are never checked against the file they cite

Bug
Category: Moderate bugs
Parent: PL-439
Serves: Better tools
Changes: flow ready check

## Current behavior

Found by the PL-439 run and review of PR #8 (2026-12-08). Lines from the pinned interface profile cite a file plus a commit and date (for example "Package.swift, <sha>, <date>"). The PL-439 check skips such refs, so a wrong profile fact is handed off as a fact unless profile freshness catches it.

## Desired behavior

A profile ref naming a file and a commit is checked against that file at that commit (or the current file when the commit is the head), and a line it does not support is kept as an assumption with the reason.

## Definition of done

```gherkin
Scenario: Wrong profile fact
  Given a profile line "Swift 5.9" citing "Package.swift, <sha>, <date>"
  And Package.swift at that commit says swift-tools-version 6.0 and never 5.9
  When the stage is applied
  Then the line is stored as an assumption with the reason
```
