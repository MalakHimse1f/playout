# PL-081: A new slice still carries slice 1 labels and exceptions

Bug

## Current behavior

After "Start next round" (PL-024), found by the PL-024 run and review, 2026-12-05:
- Allowance exceptions granted for the old slice still apply to the new one (`exceptionFor`, `record.js` ~1197). One with `over: null` approves any overrun from then on.
- The Backlog summary pane says "Built and checked" after a sign-off (`pane.js` ~45), while the list says "Signed off".
- Several labels still say "slice 1" for the current slice, e.g. "Hand off slice 1" (`pane.js` ~126) and "slice 1 of 2".

## Desired behavior

Each slice starts with its own allowance exceptions, the summary pane agrees with the list after a sign-off, and every slice label follows the current round number.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): an exception records the slice it was granted for (`slice`); one saved before this has none and counts for the slice that was open when it was granted. Exceptions stay on the record as history (Outcomes still counts them all); only the current slice's apply, show in Scope and the spec, and are cleared by a restore. Labels for the current slice say its number (slice 2 after one round) and what waits says the next (slice 3). Two texts with no record at hand say "the next slice" instead of a number (the Scope step's subtitle); a skipped-step request names the slice it was asked in. Internal ids and arguments (`slice: 1 | 2`, the `slice-1` slot scope) are unchanged.

## Definition of done

```gherkin
Scenario: Second round
  Given slice 1 had an allowance exception and was signed off
  When the user starts the next round
  Then slice 2 has no allowance exceptions and every label names slice 2

Scenario: Signed-off summary
  Given the current slice is signed off
  When the user opens the Backlog summary pane
  Then it says Signed off, as the list does
```
