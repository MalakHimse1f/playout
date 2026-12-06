# PL-352: Results that arrive while a word is being composed are held back and can land out of order

Bug
Category: Moderate bugs
Parent: PL-163
Serves: Better tools
Changes: flow typed words on refresh

## Current behavior

Found by the PL-163 run and review (2026-12-06). Since PL-163 `keepPlace` waits until an input method finishes a word. A save's result that arrives mid-word is held back too, so code reading state right after an awaited save sees the old record, and an older record could land after a newer one.

## Desired behavior

State updates apply at once and only the repaint waits for the word, and a newer record is never replaced by an older one.

## Definition of done

```gherkin
Scenario: Save during composition
  Given the person is composing a word in one field
  When a save of another field returns
  Then state holds the saved record at once
  And the page repaints once the word is finished
```
