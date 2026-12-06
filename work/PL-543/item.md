# PL-543: An item that waits on a dropped item gets no warning and is written as not in this backlog

Bug
Category: Moderate bugs
Parent: PL-222
Serves: Better tools
Changes: Backlog/item list

## Current behavior

Found by the PL-222 run and review (2026-12-06). When a proposed item waits on another item that the person drops on the Backlog step, the waiting item's card shows no warning, and Write records the wait as "X (not in this backlog)".

## Desired behavior

When an item waits on a dropped item, its card says so before Write, and the person can remove the wait or keep the dropped item. Write does not record a wait on an item it does not write without the person seeing it first.

## Definition of done

```gherkin
Scenario: A wait on a dropped item is shown on the card
  Given item B waits on item A on the Backlog step
  When the person drops item A
  Then item B's card warns that it waits on a dropped item
```
