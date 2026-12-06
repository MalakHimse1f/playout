# PL-333: A tag that points at a tree stops deleted-feature cleanup in its repository

Bug
Category: Minor bugs
Parent: PL-151
Serves: Better tools
Changes: flow work tree cleanup

## Current behavior

Found by the PL-151 review (2026-12-06). An annotated tag that points at a blob or tree makes the `git grep` in `featureGone` fail, so the answer becomes "can't tell" and deleted features in that repository are never cleaned up.

## Desired behavior

Refs that do not point at commits are skipped, and the search still answers for the rest.

## Definition of done

```gherkin
Scenario: A repository with a tree tag
  Given a repository has an annotated tag pointing at a tree
  And a feature was deleted everywhere
  When the next build runs
  Then that feature's work tree is dropped
```
