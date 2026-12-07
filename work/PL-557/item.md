# PL-557: If the Backlog screen switches away from the list while a strip hint shows, the hint stays on screen

Bug
Category: Moderate bugs
Parent: PL-550
Serves: Better tools
Changes: Backlog/plan strip

## Current behavior

Found by the PL-550 run and review (2026-12-07). When a schedule strip hint is showing and the Backlog screen switches away from the list (for example to an item's sheet or another view), the hint stays on screen over the new view until the next scroll or resize.

## Desired behavior

A strip hint closes as soon as its mark leaves the screen or the Backlog screen switches away from the list.

## Definition of done

```gherkin
Scenario: The hint closes with the list
  Given a strip hint shows for a focused work-order chip
  When the Backlog screen switches away from the list
  Then no strip hint shows
```
