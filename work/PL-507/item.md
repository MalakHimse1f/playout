# PL-507: The command line suggests --auto for the facts and decisions waits without saying what it accepts unreviewed

Bug
Category: Minor bugs
Parent: PL-370
Serves: Better tools
Changes: flow decisions run

## Current behavior

Found by the PL-370 run and review (2026-12-06). When `playout run` waits for the facts or the decisions, its last line suggests "or run with --auto." It does not say that --auto lets a stand-in confirm the proposed facts, choose the proposed options and cut to the allowance, all without anyone reviewing them.

## Desired behavior

Where the command line suggests --auto, it says in a few words what --auto accepts without review.

## Definition of done

```gherkin
Scenario: The --auto hint says what it accepts unreviewed
  Given a feature whose decisions are not chosen
  When the person runs playout run on it
  Then the waiting line suggests --auto
  And it says --auto chooses the proposed options without review
```
