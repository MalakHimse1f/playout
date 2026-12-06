# PL-151: Work tree cleanup misses some cases

Bug
Category: Serious bugs
Parent: PL-093
Serves: Better tools
Changes: flow work trees

## Current behavior

After PL-093: a feature whose record is only on a remote branch, in a stash, on a detached commit, or in a renamed folder counts as deleted and its work tree is dropped (`work-trees.js` ~403, reads only local refs/heads). A `playout build` from the command line isn't seen by the running-build guard (`http.js` ~1803), so its tree can be discarded under it. A work tree with a part removed by hand isn't shown on Review, so it can't be discarded until the next build. The Discard dialog says "every commit" but doesn't count them. Found by the PL-093 run and review, 2026-12-05.

## Desired behavior

Deleted-feature detection only drops a work tree when the feature is gone everywhere Playout can see, command-line builds block discard, a partly removed tree can be discarded from Review, and the dialog counts the commits it will delete.

## Definition of done

```gherkin
Scenario: Feature only on a remote branch
  Given a feature's record exists only on a pushed remote branch
  When the next build runs in that project
  Then its work tree is kept
```
