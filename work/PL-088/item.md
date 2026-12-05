# PL-088: History shows raw names for visual direction runs

Bug

## Current behavior

The history panel shows the internal op names "visual" and "review-visual" instead of plain words. Found by the PL-046 run and review, 2026-12-05.

## Desired behavior

History describes visual direction runs and reviews in plain words, like other steps.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the log reads "Ran visual directions", "Proposed 3 visual directions", "Accepted the visual direction “Paper”", "Rejected …" and "Took back the verdict on …". A direction is named by its current name in the record, falling back to its id if a later proposal dropped it. Eighteen other ops still have no wording; they stay listed as known gaps in test/web/log-words.test.js, so any new op without wording fails the test.

## Definition of done

```gherkin
Scenario: Plain words in history
  Given a feature has proposed and accepted a visual direction
  When the user opens history
  Then those entries read in plain words, not op names
```
