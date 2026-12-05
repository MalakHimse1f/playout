# PL-108: Linked backlog questions lose focus and order on refresh

Bug

## Current behavior

In Decide's backlog questions, any backlog event repaints the note and own-answer fields so focus and caret are lost mid-typing, and refresh() has no ordering, so a late older response can overwrite newer items and show a false Changed outside Playout after Playout's own save. Found by the PL-058 run and review, 2026-12-05.

## Desired behavior

Refreshes keep the focused field, caret and draft, and an older response never replaces a newer one.

## Definition of done

```gherkin
Scenario: Typing survives a backlog refresh
  Given a person is typing a note on a linked D-NN card
  When a backlog event refreshes the list
  Then the field keeps focus, caret and text
```
