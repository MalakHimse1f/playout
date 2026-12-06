# PL-342: A build after a partial merge throws away the unmerged part's commits without a word

Bug
Category: Moderate bugs
Parent: PL-152
Serves: Better tools
Changes: flow build in work tree

## Current behavior

Found by the PL-152 run and review (2026-12-06). After a partial merge whose merged part's work tree was removed by hand, a new build replaces the whole work tree. That throws away the unmerged part's branch and commits along with the rest, and nothing tells the owner.

## Desired behavior

A build that would drop unmerged commits asks first and says how many commits in which repositories it drops, the same way Discard does.

## Definition of done

```gherkin
Scenario: Build after a partial merge
  Given app merged, server did not and has 2 commits, and app's work tree was removed by hand
  When the owner starts a build
  Then Playout says 2 commits in server will be dropped and asks before going on
```
