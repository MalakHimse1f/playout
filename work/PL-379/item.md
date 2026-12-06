# PL-379: At 360 px the floating zoom bar covers the lower part of an open fact card

Bug
Category: UI/UX
Parent: PL-171
Serves: Better tools
Changes: Decide/fact cards

## Current behavior

Found by the PL-171 run and review (2026-12-06). At 360 px wide the floating zoom bar covers the lower part of an open fact card on Decide. This predates PL-171.

## Desired behavior

Nothing in an open fact card sits under the zoom bar at 360 px.

## Definition of done

```gherkin
Scenario: Fact card on a phone
  Given a fact card is open at 360 px wide
  When I scroll to its bottom
  Then its buttons are not covered by the zoom bar
```
