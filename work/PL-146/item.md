# PL-146: Prototype player throws a focus error on load

Bug

## Current behavior

The prototype player throws `TypeError: control?.focus is not a function` on load in normal view: at `src/web/prototype.js` ~71 `control` is `false`, not undefined, so `?.` doesn't stop the call. Found by the PL-091 run and review, 2026-12-05.

## Desired behavior

The player loads with no error and focuses the control only when there is one.

## Definition of done

```gherkin
Scenario: Open the prototype
  Given a feature has an exported concept prototype
  When the user opens it in normal view
  Then the console shows no error
```
