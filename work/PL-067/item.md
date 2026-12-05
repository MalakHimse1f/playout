# PL-067: Layout page heading slips past the left edge when panned fully right

Bug

## Current behavior

PL-014 runner, 2026-12-04. The page heading is wider than its row allows, so when the canvas is panned all the way right it moves a little past the left edge.

## Desired behavior

The page heading stays fully inside the canvas at every pan position.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the cause was the heading's cap, 100cqw of the whole board, which counts the canvas's vertical scrollbar, so the heading was a scrollbar's width (15px) wider than the view. The canvas is now its own size container and always keeps room for its scrollbar (`scrollbar-gutter: stable`), so 100cqw is the view beside the scrollbar. Chrome counts the scrollbar in a container's size unless that room is kept. Where scrollbars take width (Windows, Linux, a Mac set to always show them), the canvas now keeps that strip even when nothing scrolls down; with overlay scrollbars nothing changes.

## Definition of done

```gherkin
Scenario: Canvas panned fully right
  Given a page heading on a canvas wider than the viewport
  When the user pans the canvas all the way right
  Then the whole page heading stays inside the canvas
```
