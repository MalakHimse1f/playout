# PL-115: A failed order rewrite fails the whole review

Bug

## Current behavior

Since PL-064 the review rewrites exported order files after redrawing pictures (src/server/review.js measure). If writing an order file fails, the error stops the review and its check results are not saved. Found by the PL-064 review, 2026-12-05.

## Desired behavior

A failure writing order files during review is shown as a note, as export already does, and the review's results are still saved.

## Definition of done

```gherkin
Scenario: Review survives an order write failure
  Given a feature with exported orders
  When the review redraws pictures and writing an order file fails
  Then the review results are saved
  And a note says the orders could not be rewritten
```
