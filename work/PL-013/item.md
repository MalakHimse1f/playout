# PL-013: Layout page list can highlight the page above a jump

Bug

## Current behavior

When the user jumps to a lower frame, the page list can still highlight the page above.

## Desired behavior

A frame jump highlights its page in the list.

## Definition of done

```gherkin
Scenario: Jump to a lower page
  Given two pages are on the canvas and the first is current
  When the user jumps to a frame on the second
  Then the page list marks the second page
```
