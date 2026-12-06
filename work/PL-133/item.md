# PL-133: Outcomes counts an earlier slice's allowance exception

Bug
Category: Serious bugs
Parent: PL-081
Serves: Better tools
Changes: Outcomes/slice bars

## Current behavior

On Outcomes, a slice-2 bar shows as "over with an exception" when only slice 1 had one, because `outcomes.js` counts all exceptions. Found by the PL-081 run and review, 2026-12-05.

## Desired behavior

Outcomes counts only the exceptions granted for the slice each bar belongs to.

## Definition of done

```gherkin
Scenario: Exception only in slice 1
  Given slice 1 had an allowance exception and slice 2 has none
  When slice 2 runs over its allowance
  Then Outcomes shows slice 2 as over without an exception
```
