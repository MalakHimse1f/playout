# PL-024: Start the next slice after sign-off

Enhancement

## Desired behavior

```gherkin
Scenario: Begin a new round
  Given slice 1 is signed off and slice 2 has work waiting
  When the user starts the next round
  Then slice 2 opens with a code summary that includes what was built in slice 1
```

## Desired user experience and UI

The signed-off slice offers an action to begin the next round. The completed slice compares its estimate with actual time and tokens and lets the user choose a follow-up date.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): under "Slice accepted" on the Backlog Review page, the completed slice (estimate frozen at hand-off against actual agent time and tokens, and a follow-up date field with Save date) sits beside "Up next" with the slice 2 scenarios and Start next round. Any person seat can start it and set the date; an agent cannot. Starting the round keeps the old slice in `record.pastSlices` (what it built, its sign-off, outcome and date, and under `archived` its hand-off, plan, work orders, verdicts and calls) and makes slice 2 the slice: thinned options ship in full, and the new slice is laid out again (the Backlog's "Layout drawn" check waits for that), planned and handed off. What an earlier slice built with the same option costs nothing against the allowance and is left out of the plan's scenarios; the review still checks every scenario. Slice 2's actual time and tokens count only work orders and runs after the round started, and each earlier slice counts toward the project's estimate hit rate. A restore from the log cannot go back to a point before the last round. The Backlog then shows "Slice 2" with the current code summary (the ground footing line and what slice 1 built) and the changes from slice 1 above the steps still waiting; the right pane keeps the completed slice and its date, which can still change. Agents get what earlier slices built with the ground facts in every prompt. The rest of the app still calls the current slice "slice 1".

## Definition of done

```gherkin
Scenario: Record the outcome follow-up
  Given the completed slice has an estimate and measured usage
  When the user views the result and sets a follow-up date
  Then the estimate, actual time and tokens, and saved date are visible
```
