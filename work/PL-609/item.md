# PL-609: On a case-sensitive file system a ref whose case differs from the file name demotes its line

Bug
Category: Minor bugs
Parent: PL-439
Serves: Better tools
Changes: flow ready check

## Current behavior

Found by the PL-439 run and review of PR #8 (2026-12-08). On Linux, a ref such as "project.md" for a file named PROJECT.md cannot be read, so the PL-439 check demotes the line, though the same project on Windows or macOS keeps it.

## Desired behavior

When the exact path is missing, the check looks for a single file in that folder whose name matches ignoring case and reads it.

## Definition of done

```gherkin
Scenario: Case differs
  Given a Linux checkout with PROJECT.md stating SQLite
  And a stack line "SQLite" citing "project.md"
  When ground is applied
  Then the line stays a fact
```
