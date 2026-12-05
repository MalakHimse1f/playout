# PL-112: The held-change note talks about leaving the field

Bug

## Current behavior

src/web/js/live.js still says New changes show when you leave this field, but since PL-060 a change is held only while an input method is composing. Found by the PL-060 run and review, 2026-12-05.

## Desired behavior

The note says the change shows when the word is finished.

## Definition of done

```gherkin
Scenario: Accurate held-change note
  Given a person is composing a word with an input method
  When an outside edit arrives
  Then the note says it shows when the word is finished
```
