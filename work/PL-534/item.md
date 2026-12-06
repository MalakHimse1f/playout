# PL-534: A crash between the BACKLOG.md write and the proposal's "written" mark lets a retry write the items again

Bug
Category: Moderate bugs
Parent: PL-528
Serves: Better tools
Changes: flow backlog write

## Current behavior

Found by the PL-528 run and review (2026-12-06). Write writes the rows to BACKLOG.md and the item folders first and marks the proposal "written" afterwards. If Playout stops between the two, the proposal still looks unwritten, and pressing Write again adds the same items a second time under new IDs.

## Desired behavior

A retry after an interrupted Write does not add the items again: it finds the rows already written for this proposal, keeps their IDs and finishes the "written" mark.

## Definition of done

```gherkin
Scenario: Write after an interrupted Write adds no duplicate rows
  Given a Write that put a proposal's rows in BACKLOG.md
  And Playout stopped before the proposal was marked written
  When the person presses Write again
  Then BACKLOG.md holds each item once
  And the proposal is marked written with the first IDs
```
