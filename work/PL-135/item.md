# PL-135: Backlog offers Review the build on an unbuilt slice

Bug
Category: Serious bugs
Parent: PL-081
Serves: Better tools
Changes: Backlog/Review the build action

## Current behavior

The Backlog offers "Review the build" on a freshly planned slice 2 where nothing is built yet (not checked whether this predates PL-081). Found by the PL-081 run and review, 2026-12-05.

## Desired behavior

Review the build is offered only once the current slice has a build.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): the current slice "has a build" once one of its work orders is done (built by Playout, marked done by a person, or reported done by an agent outside Playout) or a build or fix run happened since its round started (the slice-scoped runs from PL-134). Earlier slices' builds do not count. One rule in src/core/verdicts.js (`sliceHasBuild`, `reviewWhy`) that the Backlog and the server both read.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): before the slice has a build, Review the build is hidden, not shown disabled: the slice pane offers only the build, and the Review page drops its Run review button and keeps its "Build first, then review." line. A review reached another way (the keyboard, a verdict's send-back) is turned away with "Nothing is built in slice N yet. Build first, then review."

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): the server refuses every review of an unbuilt slice with that same sentence (409), both a person's and the automatic one after a build, so a page that skips the check cannot start one. The check sits where every app review passes (the server's review job), not in the review itself: `playout review` on the command line still runs when the owner types it, as the review's own tests do before any build.

## Definition of done

```gherkin
Scenario: Freshly planned slice 2
  Given the user just started the next round and nothing is built
  When they open the Backlog
  Then Review the build is not offered
```
