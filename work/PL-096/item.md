# PL-096: Phone backlog builds have no merge back

Bug

## Current behavior

Backlog builds started from the phone get no Ready to merge, Copy instructions or Merge back; their branches are left for a person. Found by the PL-047 run and review, 2026-12-05.

## Desired behavior

Phone backlog builds offer the same Ready to merge flow as feature builds.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a phone build has no review, so its gate is the folder's own checks. Once the agent has committed, Playout runs the folder's build and test commands in the work tree. When they pass, or when the folder names none, the build reads `ready: true`. What the merge takes is the work tree as the build and its checks left it, and later edits are named and need confirming, as PL-094 does after a review. `GET /api/builds/:run/merge` and `POST /api/builds/:run/merge { confirm: true, seen? }`; the POST runs the feature build's own mergeSpace.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): merge back is owner-only, like the feature merge. The share link's access key is also the visitors' key, so POST answers 403 "Only the person running Playout can merge." to anyone but the person at the Mac, who needs no key there. GET gives the owner the target, the paths and the Copy instructions text. Anyone else with the key gets `ready`, the target branch and the files changed since the build, with "Merge it from Playout on the Mac." in place of paths and instructions. Discard is not offered for phone builds yet. This repository has no phone page, so the phone app draws these fields.

## Definition of done

```gherkin
Scenario: Merge back a phone backlog build
  Given a backlog build started from the phone has passed review
  When the owner opens it
  Then it shows Ready to merge with Copy instructions and Merge back
```
