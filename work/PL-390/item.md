# PL-390: The work order's engineering records can't be opened from the pane

Bug
Category: UI/UX
Parent: PL-177
Serves: Better tools
Changes: Backlog/work order pane

## Current behavior

Found by the PL-177 run and review (2026-12-06). Since PL-177 the work-order pane lists each engineering record (title, owner, decided or open, id), but the line has no link, so there is no way to open the record from the work order.

## Desired behavior

Each engineering record line opens the record (for the owner), as other references in the pane do.

## Definition of done

```gherkin
Scenario: Open a parent record
  Given a work order lists streaks:eng-7 from the parent release
  When I activate that line
  Then the engineering record opens
```
