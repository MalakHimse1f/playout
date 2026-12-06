# PL-242: The checker and the app disagree on "No UI change: …"

Bug
Category: Minor bugs
Parent: PL-049
Serves: Better tools
Changes: flow repository format

## Current behavior

Found by the PL-049 review (2026-12-05). work/check.mjs accepts an Enhancement without a wireframe only when its UI section says exactly "No UI change", but src/core/backlog.js also accepts "No UI change: <reason>". An item the app accepts can fail the check.

## Desired behavior

Both accept the same forms, as docs/REPOSITORY-FORMAT.md section 2 states.

## Definition of done

```gherkin
Scenario: One rule for no UI change
  Given an Enhancement whose UI section says "No UI change: server only"
  When the app reads it and the check runs
  Then both accept it, or both reject it with the same reason
```
