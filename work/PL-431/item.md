# PL-431: An item opened from the project's Backlog list closes whenever the list repaints

Bug
Category: UI/UX
Parent: PL-206
Serves: Better tools
Changes: Project page/backlog list

## Current behavior

Found by the PL-206 run and review (2026-12-06). Since PL-206 a row in the project's Backlog list opens its item below the list, but the reader closes whenever the list repaints, for example on a live backlog change.

## Desired behavior

An open item stays open across repaints, and updates in place if it changed.

## Definition of done

```gherkin
Scenario: Live change while reading
  Given I opened LG-001 from the project's Backlog list
  When another item's row changes live
  Then LG-001 stays open
```
