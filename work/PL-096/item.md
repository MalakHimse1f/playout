# PL-096: Phone backlog builds have no merge back

Bug

## Current behavior

Backlog builds started from the phone get no Ready to merge, Copy instructions or Merge back; their branches are left for a person. Found by the PL-047 run and review, 2026-12-05.

## Desired behavior

Phone backlog builds offer the same Ready to merge flow as feature builds.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a phone build has no review, so its gate is the folder's own checks. Once the agent has committed, Playout runs the folder's build and test commands in the work tree. When they pass, or when the folder names none, the build reads `ready: true`. What the merge takes is the work tree as the build and its checks left it, and later edits are named and need confirming, as PL-094 does after a review. The phone gets `GET /api/builds/:run/merge` (target, Copy instructions text, edits since) and `POST /api/builds/:run/merge { confirm: true, seen? }`, which runs the feature build's own mergeSpace. Both need the access key. The instructions name work tree paths on the Mac, which the build list still never shows. Discard is not offered for phone builds yet. This repository has no phone page, so the phone app draws these fields.

## Definition of done

```gherkin
Scenario: Merge back a phone backlog build
  Given a backlog build started from the phone has passed review
  When the owner opens it
  Then it shows Ready to merge with Copy instructions and Merge back
```
