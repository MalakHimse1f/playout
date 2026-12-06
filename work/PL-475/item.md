# PL-475: Ask's Try again on a change sends the element picked at retry time, not the one the change was sent with

Bug
Category: Moderate bugs
Parent: PL-408
Serves: Better tools
Changes: Ask/concept log

## Current behavior

Found by the PL-408 run and review (2026-12-06). Try again on a failed change in Ask (src/web/js/ask.js) sends whatever element is picked on the canvas when it is pressed, not the element the change was first sent with. If the owner picked another element in between, the retry becomes a different change: its elements differ, so the screens kept by the failed try are not used and the screens are paid for again.

## Desired behavior

Try again sends the change with the same words and the same element it was first sent with, whatever is picked on the canvas at the time.

## Definition of done

```gherkin
Scenario: Element picked again before Try again
  Given a change sent with the "pay-button" element picked whose demo rebuild failed
  And the owner then picks the "header" element on the canvas
  When the owner presses Try again on that change
  Then the request names the "pay-button" element
  And only the demo is rebuilt
```
