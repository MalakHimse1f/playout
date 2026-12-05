# PL-064: Review redraws pictures without rewriting the exported orders

Bug

## Source

PL-006 runner, 2026-12-04. After PL-006, exported orders link only drawings that rendered.

## Desired behavior

When the review step redraws pictures and a render fails or recovers, the exported `orders/*.md` files are written again, so they never link a picture that is not there or call a drawn picture missing. Copy already re-exports first, so the handoff is correct; only the files on disk can be stale.
