# PL-121: Backlog sheet footer buttons are small and wrap on a phone

Bug

## Current behavior

On a phone the Backlog detail sheet footer's wide buttons are 34px tall and the small ones 28px, under the 44px touch size; at 390px the small row (Comment, Hold, Mark done, Close) wraps to two rows, and at 320px Close wraps onto a third footer row. Found by the PL-075 run and review, 2026-12-05.

## Desired behavior

Footer buttons are at least 44px tall on touch screens and the small buttons fit one row at 375px and up.

## Definition of done

```gherkin
Scenario: Footer buttons fit a finger
  Given a Backlog detail sheet open on a 375px touch screen
  When the user looks at the footer
  Then every button is at least 44px tall
  And the small buttons sit on one row
```
