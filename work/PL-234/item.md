# PL-234: Make a demo loose ends: canned text on fields, a long way back, shared tab ids and old prototypes

Bug
Category: UI/UX
Parent: PL-208
Serves: Better tools
Changes: Concepts canvas/demo frame

## Current behavior

From the PL-208 review (2026-12-05), each small:

- Canned texts cover only part of what a tap changes: in the review's real run, adding a $389 planned purchase lowered Dec 11 and the low point, but Dec 16 to 17 and the Dec 18 paycheck row still showed the old balance. guidance/stages/app.md could ask for every later balance the screen shows.
- A tap's canned text (`set`) aimed at an `input` or `textarea` changes nothing on screen: the player replaces the element's first text, and a field has none.
- "back" walks the demo's history, which grows on every forward tap, so after Save goes to the ledger by `go` instead of `back`, back returns to the add screen.
- In the demo, a tap on a data-el id that several screens share (a tab bar's `tab-home`) selects the spec entry of the first screen that names it, not of the screen shown.
- A concept whose prototype was written before PL-208 (no `data-screen`) is sent back on an Ask change until the agent adds `data-screen` to every screen, though nothing reads it there.
- A concept that cannot be saved names the file system's error in its step ("could not be saved: EPERM: ... 'C:\...'"), which shows the machine's paths to anyone who can see the Brief (from PL-181; the swap's own error no longer does).

## Desired behavior

Canned text on a field shows as its value; back after a tap that returns to an earlier screen goes where a person expects; the spec follows the screen shown; old prototypes change without a new requirement; step labels say what failed without paths.

## Definition of done

```gherkin
Scenario: Canned text on a field
  Given a demo whose Save sets "$489.00" on the amount field of the review screen
  When I tap Save
  Then the review screen's amount field shows "$489.00"

Scenario: The spec follows the screen shown
  Given a demo whose Ledger and Settings screens both have a tab bar with "tab-home"
  When I tap "tab-home" on Settings
  Then the spec shows the Settings screen's "tab-home" entry
```
