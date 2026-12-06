# PL-478: The repository format row for kept change screens says they are kept only after a failed demo rebuild

Bug
Category: Minor bugs
Parent: PL-408
Serves: Better tools
Changes: flow repository format

## Current behavior

Found by the PL-408 run and review (2026-12-06). The docs/REPOSITORY-FORMAT.md row for `concept-changes/<n>.json` says the screens are kept when they passed their checks "while the demo rebuild after it failed". They are kept as soon as they pass their checks, before the demo rebuild, until the change lands.

## Desired behavior

The row says the screens are kept once they pass their checks, until the change lands or another step removes them.

## Definition of done

```gherkin
Scenario: Reading the kept change screens row
  Given docs/REPOSITORY-FORMAT.md
  When a reader looks at the row for concept-changes/<n>.json
  Then it says the screens are kept once they pass their checks
  And it does not say they are kept only after a failed demo rebuild
```
