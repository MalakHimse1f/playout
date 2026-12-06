# PL-138: Wrong-line reports can't name a visual direction line

Bug
Category: Serious bugs
Parent: PL-086
Serves: Better tools
Changes: flow outside reports

## Current behavior

Since PL-086 order files for outside agents carry a Visual direction section, but report matching (`src/core/reports.js` ~69) builds its line list without those lines. A report about a wrong token matches no line ("no line of the order is like it"). Found by the PL-086 run and review, 2026-12-05.

## Desired behavior

A report about a visual direction line matches that line and is routed to the Visual step, or the order tells agents those lines can't be reported.

## Definition of done

```gherkin
Scenario: Agent reports a wrong token
  Given an order lists the accepted visual direction's tokens
  When an outside agent reports one token line as wrong
  Then the report is matched to that line and shown for the Visual step
```
