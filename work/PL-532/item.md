# PL-532: playout run --auto stops for good when a fact can only be answered by engineering

Bug
Category: Moderate bugs
Parent: PL-528
Serves: Better tools
Changes: flow decisions run

## Current behavior

Found by the PL-528 run and review (2026-12-06). When a fact's only answer needs engineering, `playout run --auto` stops and cannot go on, because the command line has no way to confirm a fact as engineering (related to PL-506, which has no command to confirm a fact at all). The person has to leave the command line for the app.

## Desired behavior

The command line can confirm a fact as engineering, and `playout run --auto` either does that for a fact whose only answer is engineering or stops with a hint naming the command that does, so the run can go on from the command line.

## Definition of done

```gherkin
Scenario: A fact that only engineering can answer does not end an automatic run
  Given a feature whose only open fact needs engineering
  When the person runs "playout run --auto"
  Then the run can confirm that fact as engineering from the command line
  And the run goes on past Facts
```
