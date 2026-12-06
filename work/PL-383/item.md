# PL-383: The Link to a backlog question button doesn't hint that a close match exists

Bug
Category: UI/UX
Parent: PL-172
Serves: Better tools
Changes: Decide/question link chooser

## Current behavior

Found by the PL-172 run and review (2026-12-06). Since PL-172 close titles are suggested in the link chooser, but the "Link to a backlog question" button gives no hint that a close match exists until the chooser opens.

## Desired behavior

When a close match exists, the button's row says so (for example "A similar question exists").

## Definition of done

```gherkin
Scenario: Close match exists
  Given a decision whose title is close to an Open D-NN question
  When I look at the decision on Decide
  Then its link row says a similar question exists
```
