# PL-506: The command line has no command to confirm a fact, so its facts waiting hint can only point to the app or --auto

Bug
Category: Minor bugs
Parent: PL-370
Serves: Better tools
Changes: flow decisions run

## Current behavior

Found by the PL-370 run and review (2026-12-06). When `playout run` waits because the facts need a confirmed answer, it says "Confirm them in the Decide step, or run with --auto." The command line has no command to confirm a fact, so a person working only there must open the app or let --auto confirm every proposed fact unreviewed.

## Desired behavior

The command line has a command to confirm a fact, and the facts waiting hint names it.

## Definition of done

```gherkin
Scenario: The facts hint names a command line way to confirm
  Given a feature whose facts need a confirmed answer
  When the person runs playout run on it
  Then the waiting line names a playout command that confirms a fact
  And running that command lets the next run draw the decisions
```
