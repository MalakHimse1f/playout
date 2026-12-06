# PL-255: Outcomes delivery leaves out work stamped exactly at the round start

Bug
Category: Minor bugs
Parent: PL-134
Serves: Better tools
Changes: Outcomes/delivery

## Current behavior

Found by the PL-134 review (2026-12-05). Spend and build commits count something stamped exactly at the round start in the new round, but Outcomes' delivery (merged pull requests, merge commits, bug issues) still leaves it out.

## Desired behavior

Every Outcomes total uses the same boundary: something stamped at or after the round start belongs to that round.

## Definition of done

```gherkin
Scenario: A pull request merged at the round start
  Given a pull request was merged at exactly the moment round 2 started
  When I open Outcomes
  Then it counts in round 2's delivery
```
