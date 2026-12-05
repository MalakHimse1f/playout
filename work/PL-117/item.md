# PL-117: A facts answer that narrows targets is ignored when the feature names its own

Bug

## Current behavior

featureTargetIds in targets.js uses the feature's own target list first, so a facts answer that narrows the targets has no effect on a feature that names its own, and nothing tells the person. Found by the PL-066 run and review, 2026-12-05.

## Desired behavior

Playout says when a facts answer about targets is overridden by the feature's own list, or applies the narrowing.

## Definition of done

```gherkin
Scenario: Overridden targets answer is visible
  Given a feature that names its own targets
  When a facts answer narrows the targets
  Then the person sees that the answer did not change the feature's targets, or the targets narrow
```
