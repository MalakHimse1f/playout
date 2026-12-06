# PL-535: Two Playout processes on one project can both write the same backlog proposal

Bug
Category: Moderate bugs
Parent: PL-528
Serves: Better tools
Changes: flow backlog write

## Current behavior

Found by the PL-528 run and review (2026-12-06). The check that a backlog proposal is "already written" runs outside the project lock, so two Playout processes on the same project can both pass it and both write the proposal's items.

## Desired behavior

The "already written" check and the write happen under the project lock, so only one process writes a proposal and the other is told it is already written.

## Definition of done

```gherkin
Scenario: Two writes of one proposal write it once
  Given two Playout processes open the same project
  When both press Write on the same backlog proposal at the same time
  Then the proposal's items are written once
  And the second process says the proposal is already written
```
