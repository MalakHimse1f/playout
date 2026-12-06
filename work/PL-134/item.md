# PL-134: Measured so far includes earlier slices

Bug
Category: Serious bugs
Parent: PL-081
Serves: Better tools
Changes: Backlog/Measured so far

## Current behavior

In a new slice, the Backlog's "Measured so far" includes runs and tokens from earlier slices. Found by the PL-081 run and review, 2026-12-05.

## Desired behavior

Measured so far counts only the current slice's runs and tokens.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): a run belongs to the slice whose round was open when it started, the same rule that scopes allowance exceptions (core/record.js, sliceAt). Runs get no new field, so records from before this fix are read the same way. If a round kept no start time, every run counts, as before.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): everything that totals runs for the current slice reads one list (core/sizing.js, sliceRuns). That covers Measured so far in the Backlog summary and before the slice is planned, the builds shown on a work order, the agent time that fix rounds hold against the allowance, the estimate against actual, and Outcomes' spend for the round.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): Runs and cost still lists every run of the whole feature, as its title says. Measured so far links to it. Before slice 2 is planned, Measured so far shows the same line as the summary does, and it shows once the feature has any run: "0 tokens, 0:00 of agent time over 0 runs."

## Definition of done

```gherkin
Scenario: Round 2 starts
  Given slice 1 used runs and tokens
  When the user starts the next round
  Then Measured so far for slice 2 starts at zero
```
