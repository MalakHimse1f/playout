# PL-612: Alone in the engineering seat, a person’s Decide picks can never become the choice

Bug
Category: Serious bugs
Serves: Better tools
Changes: Decide/decision canvas

## Current behavior

Found while fixing the Decide pick (2026-12-10). The owner of a Playout used by one person sits in the engineering seat. Every pick there goes in as a version on a comment and is backed by engineering. The two-backers rule then refuses the same person backing it for product ("You already backed this as engineering. Waiting for a second person to back product."), so the version never settles and the decision is never chosen. Each pick also opens a comment on the decision, and an open comment locks it: after switching to the product seat, that decision still cannot be chosen directly. Nothing on the Decide step says that a second person is needed, or that the product seat chooses directly. The lead seat, the owner's default, cannot back a version at all, so in a decision held by a comment a lead's pick only proposes, and an own answer an agent built out cannot become the choice without switching seats.

## Desired behavior

A person alone in the engineering or lead seat is told, before the first pick, that picks there wait for a second person in the product seat, and is offered the product seat. Comments that only carry that person's own picks do not keep the decision locked when they switch to product.

## Definition of done

```gherkin
Scenario: Alone in the engineering seat
  Given only the owner uses this Playout, in the engineering seat
  When they open a decision on the Decide step
  Then the step says picks here wait for a second person in the product seat
  And it offers to switch to the product seat

Scenario: Switching after picking
  Given the owner picked an option from the engineering seat, so a comment holds the decision
  When they switch to the product seat and pick an option
  Then that option is the choice
```
