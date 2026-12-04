# PL-009: Copy waits for every drawing after a Layout edit

Bug

## Current behavior

The first Backlog Copy after a Layout change waits for every screen to redraw, including screens outside the selected order.

## Desired behavior

Copy returns the order with its current drawings without waiting for unrelated drawing work.

## Definition of done

```gherkin
Scenario: Copy after editing one state
  Given a feature has multiple drawings and one state on the order has changed
  When the user copies the order
  Then Copy waits for the drawing it needs and does not wait for unrelated screens to redraw
```
