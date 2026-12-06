# PL-356: The kept-words toast stays over the join dialog and reads its whole list again

Bug
Category: Minor bugs
Parent: PL-163
Serves: Better tools
Changes: All screens/toasts

## Current behavior

Found by the PL-163 run and review (2026-12-06). The kept-words toast stays over the visitor join dialog (`join.js` keeps it). Each time more words gather, its live region reads the whole list again.

## Desired behavior

The toast hides while the join dialog is open, and only the newly kept words are announced.

## Definition of done

```gherkin
Scenario: More words gather
  Given the kept-words toast holds words from one field
  When words from a second field are kept
  Then a screen reader hears only the second field's words
```
