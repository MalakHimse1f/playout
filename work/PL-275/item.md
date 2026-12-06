# PL-275: Layout problems on rows that share a part id still look new after an insert

Bug
Category: Moderate bugs
Parent: PL-129
Serves: Better tools
Changes: flow layout check

## Current behavior

Found by the PL-129 review (2026-12-05). Since PL-129, list items are matched by id, but rows that repeat one part id (common in lists) are told apart only by their order. Inserting a row of the same part ahead of a bad one still flags the old problem as new. Deleting or reordering items ahead of a bad one works but has no tests.

## Desired behavior

Rows that share a part id are told apart by their content before their order, and deletes and reorders are covered by tests.

## Definition of done

```gherkin
Scenario: Insert a row of the same part
  Given a list has two rows of part row and the second has a problem
  When a redraw inserts another row of part row first and adds no problem
  Then the redraw is not sent back

Scenario: Delete an item ahead of a bad one
  Given a screen has a problem on its third note
  When a redraw removes the first note and adds no problem
  Then the redraw is not sent back
```
