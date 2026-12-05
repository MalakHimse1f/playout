# PL-064: Review redraws pictures without rewriting the exported orders

Bug

## Current behavior

Found by the PL-006 runner, 2026-12-04. After PL-006, exported orders link only drawings that rendered. When the review step redraws pictures and a render fails or recovers, the exported `orders/*.md` files on disk are not written again, so they can link a picture that is not there or call a drawn picture missing. Copy already re-exports first, so the handoff itself is correct.

## Desired behavior

Whenever the review step redraws pictures, the exported `orders/*.md` files are written again, so they never link a missing picture or call a drawn one missing.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the review writes again only the order files already on disk, each by itself, through the same writer an export uses. An order the plan has but nobody exported stays unwritten; an order file Playout wrote that left the plan is still removed as an export does.

## Definition of done

```gherkin
Scenario: A failed redraw is reflected in the exported orders
  Given a feature with exported orders that link a drawn picture
  When the review step redraws pictures and that render fails
  Then the orders on disk no longer link that picture and call it missing

Scenario: A recovered redraw is reflected in the exported orders
  Given exported orders that call a picture missing
  When the review step redraws pictures and that render succeeds
  Then the orders on disk link the picture
```
