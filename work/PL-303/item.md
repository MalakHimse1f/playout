# PL-303: Ask's change entries lose their Undone state and can briefly show twice

Bug
Category: UI/UX
Parent: PL-202
Serves: Better tools
Changes: Ask/concept log

## Current behavior

Found by the PL-202 review (2026-12-05). After Undo on an entry Ask rebuilt for a change made in another tab or before a reload, the entry disappears instead of saying "Undone. X is back as it was." The Undone state is kept only for the visit, so after a reload an undone change's entry says "updated on the canvas" with no Undo. If an entry is still marked running when its job has finished, Ask can briefly show a second entry for the same change.

## Desired behavior

A change entry keeps saying it was undone after Undo and after a reload, and each change has exactly one entry.

## Definition of done

```gherkin
Scenario: Undo a change made in another tab, then reload
  Given Ask shows a rebuilt entry for a change made in another tab
  When I choose Undo and then reload
  Then the entry says Undone and the concept is back as it was
  And there is one entry for that change
```
