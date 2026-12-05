# PL-088: History shows raw names for visual direction runs

Bug

## Current behavior

The history panel shows the internal op names "visual" and "review-visual" instead of plain words. Found by the PL-046 run and review, 2026-12-05.

## Desired behavior

History describes visual direction runs and reviews in plain words, like other steps.

## Definition of done

```gherkin
Scenario: Plain words in history
  Given a feature has proposed and accepted a visual direction
  When the user opens history
  Then those entries read in plain words, not op names
```
