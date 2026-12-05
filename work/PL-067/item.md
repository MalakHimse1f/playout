# PL-067: Layout page heading slips past the left edge when panned fully right

Bug

## Current behavior

PL-014 runner, 2026-12-04. The page heading is wider than its row allows, so when the canvas is panned all the way right it moves a little past the left edge.

## Desired behavior

The page heading stays fully inside the canvas at every pan position.

## Definition of done

```gherkin
Scenario: Canvas panned fully right
  Given a page heading on a canvas wider than the viewport
  When the user pans the canvas all the way right
  Then the whole page heading stays inside the canvas
```
