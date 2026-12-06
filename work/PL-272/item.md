# PL-272: Slice 2 can be planned from slice 1's screens before it is laid out again

Bug
Category: Moderate bugs
Parent: PL-265
Serves: Better tools
Changes: flow slice planning

## Current behavior

Found by the PL-265 run and review (2026-12-05). In slice 2 the server runs the plan from slice 1's screens before the slice is laid out again. Only the Backlog page's button waits for a fresh layout; the server's own check (`requireChoices`) does not look at the layout. The project page then shows Backlog for a slice whose screens are still slice 1's.

## Desired behavior

The server refuses to plan a slice whose layout has not been drawn for it, with the same sentence the Backlog shows.

## Definition of done

```gherkin
Scenario: Plan before relayout
  Given the next round has just started and slice 2 is not laid out
  When a plan request reaches the server
  Then it is refused with a sentence saying to lay out slice 2 first
```
