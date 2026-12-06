# PL-354: The next question's answer box gets the words typed in the previous one

Bug
Category: Moderate bugs
Parent: PL-163
Serves: Better tools
Changes: flow typed words on refresh

## Current behavior

Found by the PL-163 run and review (2026-12-06). Words are matched to a redrawn field by place and label. A different field at the same place with the same label (the next question's "Your answer") gets the previous field's words. This was already so for the focused field and since PL-163 also covers fields the person left.

## Desired behavior

Words go back only to the same field (same question or record key); words for a field that is gone go to the kept-words toast.

## Definition of done

```gherkin
Scenario: Next question after an answer
  Given the person typed in Your answer for question 1 and the refresh replaces it with question 2
  When the refresh happens
  Then question 2's Your answer is empty and the words are in the kept-words toast
```
