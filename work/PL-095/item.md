# PL-095: A partial multi-repository merge says nothing was merged

Bug

## Current behavior

When a merge across several repositories fails partway, the earlier parts are already merged, but the error says only "Nothing was merged there". Found by the PL-047 run and review, 2026-12-05.

## Desired behavior

The message names which repositories merged and which did not.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the reason the failing part gave is kept, and the message ends with "app was merged into main. server was not merged.". Each part is recorded as merged (target and commit) in work-tree.json as soon as its target moves, and the merge dialog shows "(merged already, sha)" beside it. A retry runs every part again rather than skipping merged ones: for a merged part its target already has the commit, so nothing moves.

## Definition of done

```gherkin
Scenario: Partial merge is reported truthfully
  Given a feature spans two repositories
  When the second merge fails after the first succeeded
  Then the message says the first merged and the second did not
```
