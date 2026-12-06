# PL-405: A stuck git command in a work tree request hangs it forever

Bug
Category: Moderate bugs
Parent: PL-211
Serves: Better tools
Changes: flow build in work tree

## Current behavior

Found by the PL-211 run and review (2026-12-06). The server's `git()` helper in `src/server/work-trees.js` has no timeout, unlike the ones in `repo-guard.js` and `checks.js`, so a stuck git hook or a signing prompt would hang a request with no end.

## Desired behavior

Every git command Playout runs has a time limit and fails in plain words when it is reached.

## Definition of done

```gherkin
Scenario: A hook that never ends
  Given a work tree's git hook never exits
  When the owner merges back
  Then the request ends with a plain message that git did not finish
```
