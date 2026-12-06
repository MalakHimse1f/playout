# PL-353: Fields outside the main page, such as the Ask input, lose words on a refresh

Bug
Category: Moderate bugs
Parent: PL-163
Serves: Better tools
Changes: flow typed words on refresh

## Current behavior

Found by the PL-163 run and review (2026-12-06). `keepPlace` and `keepWords` cover fields inside `#app` only. Fields outside it, such as the Ask panel's input, are not covered, so a repaint of that area can drop unsent words.

## Desired behavior

Every field Playout repaints keeps its unsent words, wherever it sits.

## Definition of done

```gherkin
Scenario: Ask input during a refresh
  Given the person typed a question in Ask and has not sent it
  When the Ask panel repaints
  Then the question is still in the input
```
