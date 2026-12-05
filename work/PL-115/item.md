# PL-115: A failed order rewrite fails the whole review

Bug

## Current behavior

Since PL-064 the review rewrites exported order files after redrawing pictures (src/server/review.js measure). If writing an order file fails, the error stops the review and its check results are not saved. Found by the PL-064 review, 2026-12-05.

## Desired behavior

A failure writing order files during review is shown as a note, as export already does, and the review's results are still saved.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the note goes through the same `emit(ctx, 'note', 'export', ...)` path an export uses when its outputs are not written, labelled with the export stage and reading "orders were not written again: <error>". The review results keep `orders: { ok: false, error }` and the review page warns "The orders were not written again. <reason>. Export again to update them." The orders keep what they said before; the next export writes them. Only a failed file system call is caught; a bug rendering an order still fails the review. Only the review's call is caught: an export whose order write fails still fails as before, with its "outputs were not written" note.

## Definition of done

```gherkin
Scenario: Review survives an order write failure
  Given a feature with exported orders
  When the review redraws pictures and writing an order file fails
  Then the review results are saved
  And a note says the orders could not be rewritten
```
