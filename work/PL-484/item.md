# PL-484: A leftover .next/ with no swap marker is reported at start-up as an interrupted step that removed its unfinished files

Bug
Category: Minor bugs
Parent: PL-407
Serves: Better tools
Changes: flow concept change swap

## Current behavior

Found by the PL-407 run and review (2026-12-06). When a concept has a .next/ folder but no swap marker, start-up reports an interrupted "change, Undo or Make a demo" that "removed its unfinished files". No rename was made, so the line reads as if more happened than did.

## Desired behavior

For a .next/ with no swap marker, the start-up line says only that unfinished files of a step that had not started swapping were removed.

## Definition of done

```gherkin
Scenario: Leftover .next/ without a marker
  Given concept 1 has a .next/ folder and no .next/swap.json
  When Playout starts
  Then the start-up line says unfinished files were removed before any swap began
  And it does not say a change, Undo or Make a demo was interrupted
```
