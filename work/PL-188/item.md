# PL-188: A confirmed fact card snaps shut while the rest glides

Bug
Category: UI/UX
Parent: PL-180
Serves: Better tools
Changes: Decide/facts canvas

## Current behavior

Since PL-180, confirming a fact glides the facts canvas to the next open fact, but the confirmed card collapses to its row at once with no height change animated, the one abrupt piece of the move (`src/web/js/steps/decide.js` nextFact). Found by the PL-180 run, 2026-12-05.

## Desired behavior

The confirmed card shrinks to its row as part of the same glide.

## Definition of done

```gherkin
Scenario: Confirmed card shrinks smoothly
  Given a fact card is open
  When I confirm it
  Then the card shrinks to its row while the next fact glides into place
```
