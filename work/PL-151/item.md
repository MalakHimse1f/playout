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

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): "everywhere Playout can see" is the project folder (any feature folder whose record names the feature, so a folder renamed by hand counts), the other checkouts of its repository, and every commit of the repository apart from Playout's own `playout/` branches and work trees: branches, remote branches, tags, each checkout's HEAD, each stash (staged and untracked files too), and commits a reflog still holds that no branch has. A record is found at any folder, so a project folder moved inside the repository counts too. When git cannot tell, the work tree is kept. One function, `featureGone` in `work-trees.js`, answers this for every cleanup.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): builds and reviews from the web app and from the command line each write a file under `$PLAYOUT_HOME/state/<project>/features/<feature>/running/`, named by their process id, while they run in the work tree. A discard or merge from anywhere is refused while one of those processes is alive; a file whose process is gone (killed) is ignored and cleared. A run touches its file every 30 seconds, and a file not touched for 10 minutes is ignored and cleared too, because Windows soon gives a killed process's id to another process.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): on Review, a work tree with a part removed by hand shows "Work tree partly removed" with the removed part named and only Discard offered; merge and instructions are not offered for it, and the next build still replaces it whole.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the Discard dialog counts the commits only the branch has (no other branch, tag or remote branch has them), as "with N commits no other branch has", per repository when the work tree has several. When git cannot count them, it says "with every commit on it" as before.

## Definition of done

```gherkin
Scenario: Feature only on a remote branch
  Given a feature's record exists only on a pushed remote branch
  When the next build runs in that project
  Then its work tree is kept
```

```gherkin
Scenario: Feature only in a stash, on a detached commit or in a renamed folder
  Given a feature's record exists only in a stash, on a detached commit, or in a feature folder renamed by hand
  When the next build runs in that project
  Then its work tree is kept
```

```gherkin
Scenario: Feature gone everywhere
  Given a feature's record was deleted and the deletion committed, and nothing else Playout can see has it
  When the next build runs in that project
  Then its work tree and branch are removed
```

```gherkin
Scenario: A command-line build blocks the discard
  Given "playout build" is running on a feature from the command line
  When the owner discards the feature's work tree on Review
  Then the discard is refused and says a build from the command line is running
  And the work tree is still there
```

```gherkin
Scenario: A partly removed work tree is discarded from Review
  Given a feature's work tree had a part removed by hand
  When the owner opens Review
  Then the work tree is shown as partly removed with Discard offered
  And discarding it removes the rest and its branch
```

```gherkin
Scenario: The discard dialog counts the commits
  Given a feature's branch has commits no other branch has
  When the owner opens the Discard dialog
  Then it says how many commits are deleted with the branch
```
