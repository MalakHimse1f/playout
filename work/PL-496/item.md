# PL-496: A closing popover stays in the page for 200 ms and matches a plain popover selector

Bug
Category: Minor bugs
Parent: PL-237
Serves: Better tools
Changes: All screens/popover controls

## Current behavior

Found by the PL-237 run and review (2026-12-06). A closing popover stays in the page as `.pop.out` for 200 ms while it fades. Code that looks for an open popover with a plain class selector such as `.pop` can find the closing one.

## Desired behavior

Code looking for the open popover finds only an open one, never one that is closing.

## Definition of done

```gherkin
Scenario: A closing popover is not found as open
  Given a popover is closing
  When code looks for the open popover
  Then it does not find the closing one
```
