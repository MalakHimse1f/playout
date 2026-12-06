# PL-372: The Research tab keeps its done tick while Ground is out of date

Bug
Category: Minor bugs
Parent: PL-170
Serves: Better tools
Changes: All screens/step tabs

## Current behavior

Found by the PL-170 run and review (2026-12-06). Since PL-170 the Brief tab shows the grey ready mark while Ground is out of date, but the Research tab keeps its done tick while the Ground it was built on is out of date.

## Desired behavior

The Research tab's mark and spoken status say out of date while its Ground is.

## Definition of done

```gherkin
Scenario: Stale Ground under Research
  Given Research is done and Ground is out of date
  When I look at the step tabs
  Then the Research tab is not marked done
```
