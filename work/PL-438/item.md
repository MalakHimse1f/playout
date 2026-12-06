# PL-438: Backlog list rows have a row role but their cells don't

Bug
Category: Minor bugs
Parent: PL-206
Serves: Better tools
Changes: Project page/backlog list

## Current behavior

Found by the PL-206 run and review (2026-12-06). The project's Backlog list rows use `role="row"` but their cells have no `role="cell"`, so screen readers can't read them as a table. This predates PL-206.

## Desired behavior

Rows and cells use matching table roles, or plain list semantics.

## Definition of done

```gherkin
Scenario: Screen reader in the Backlog list
  Given the project's Backlog list has three rows
  When a screen reader reaches it
  Then it reads each row's cells with their column names
```
