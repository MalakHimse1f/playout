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

Decided 2026-12-05 by the orchestrator for Lane (evening run; Lane may change it): the record is the only source of a bar's exception, read through the same `sliceExceptions` the ready check uses; log lines no longer count, because a reopen clears the slice's exception from the record while its log line stays. The chart stripes a bar only when it went over with its own slice's exception, as its caption already says; a bar over without one is a plain bar above the limit line, and its tooltip and the Recent slices size read "over, no exception". The list of exceptions still shows every slice's, each with its slice.

## Definition of done

```gherkin
Scenario: Exception only in slice 1
  Given slice 1 had an allowance exception and slice 2 has none
  When slice 2 runs over its allowance
  Then Outcomes shows slice 2 as over without an exception
```
