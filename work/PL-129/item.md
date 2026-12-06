# PL-129: Inserting a list item flags existing layout problems as new

Bug
Category: Serious bugs
Parent: PL-080
Serves: Better tools
Changes: flow layout check

## Current behavior

Layout-check problems are keyed by path (PL-080, `src/server/layout-requests.js` ~87). Paths end in list positions such as `notes[i]`, `tabs.items[i]`, `library[j]` or `parts[i]`, so when an agent inserts an item ahead of an existing bad one, the old problem counts as new and the change is sent back. Found by the PL-080 run and review, 2026-12-05.

## Desired behavior

Problems on list items are matched by the item's id where it has one, so inserting or reordering items doesn't make old problems look new.

## Definition of done

```gherkin
Scenario: Insert ahead of a bad note
  Given a screen already has a problem on its second note
  When a redraw inserts a new note first and adds no problem
  Then the redraw is not sent back
```
