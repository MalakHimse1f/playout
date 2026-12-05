# PL-103: A row folder without item.md stays writable

Bug

## Current behavior

A backlog row whose work folder exists but has no item.md is only a warning, not read only; its status can still change between statuses other than the starting one. Found by the PL-059 run and review, 2026-12-05.

## Desired behavior

A row with no item.md is read only with its problem, like a row with no folder.

## Definition of done

```gherkin
Scenario: Missing item.md makes the row read only
  Given a row whose work folder has no item.md
  When a person changes its status
  Then the change is refused with the problem named
```
