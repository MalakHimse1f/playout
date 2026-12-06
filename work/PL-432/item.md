# PL-432: Inline code in an item shows as literal backticks in the reader

Bug
Category: Minor bugs
Parent: PL-206
Serves: Better tools
Changes: Project page/backlog list

## Current behavior

Found by the PL-206 run and review (2026-12-06). The item reader renders item.md text as plain text, so inline backticks (spec paths, data-el names) show as literal backticks.

## Desired behavior

Inline code shows as code (still as text, never HTML).

## Definition of done

```gherkin
Scenario: Item with a file path
  Given an item's behavior mentions `src/core/record.js` in backticks
  When I open it from the Backlog list
  Then the path shows as code without backticks
```
