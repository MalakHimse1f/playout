# PL-257: playout review on the command line runs on a slice with nothing built

Bug
Category: Minor bugs
Parent: PL-135
Serves: Better tools
Changes: flow command-line review

## Current behavior

Found by the PL-135 run (2026-12-05). Since PL-135 the app and its server refuse to review a slice with nothing built, but `playout review` on the command line still runs the review. The check sits in the server's review job, not in the review itself, because about 15 existing review tests run on projects with nothing built.

## Desired behavior

The command-line review refuses an unbuilt slice with the same sentence as the app, and the review tests build something first.

## Definition of done

```gherkin
Scenario: Command-line review of an unbuilt slice
  Given slice 2 has nothing built
  When the owner runs playout review
  Then it says "Nothing is built in slice 2 yet. Build first, then review."
  And no review runs
```
