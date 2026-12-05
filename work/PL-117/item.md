# PL-117: A facts answer that narrows targets is ignored when the feature names its own

Bug

## Current behavior

featureTargetIds in targets.js uses the feature's own target list first, so a facts answer that narrows the targets has no effect on a feature that names its own, and nothing tells the person. Found by the PL-066 run and review, 2026-12-05.

## Desired behavior

Playout says when a facts answer about targets is overridden by the feature's own list, or applies the narrowing.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): apply the narrowing, as the intersection of the feature's own list and the facts answer. The runner found that clearly wrong in the code and chose the note instead, the option easiest to change later. The targets answer comes from the Platforms fact, whose card shows only the device picker, not its answers. With the intersection, a device the confirmed answer leaves out could never be switched back on from any picker, and the picker would still say it was added. So the feature's own list keeps winning, and when it overrides the answer, the fact card's "What these targets set" list (and the inspector) says: The answer "…" did not change this feature's devices. The devices picked for this feature win. Applying the narrowing later is a change to `featureTargetIds` plus a way to change the Platforms answer from its card.

## Definition of done

```gherkin
Scenario: Overridden targets answer is visible
  Given a feature that names its own targets
  When a facts answer narrows the targets
  Then the person sees that the answer did not change the feature's targets, or the targets narrow
```
