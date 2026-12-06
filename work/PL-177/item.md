# PL-177: Gap children's pinned parent references don't show outside the stop

Bug
Category: Serious bugs
Parent: PL-123
Serves: Better tools
Changes: Backlog/work order pane

## Current behavior

Since PL-123 an engineering stop in a gap child keeps a cited parent reference (shown as `<parent>:eng-N`) and routes to its owner, but the work-order pane (`src/web/js/backlog/pane.js` ~293) and the export and backlog sections take an order's refs from `engineeringRefsForOrder`, which ignores pinned parent refs, so they don't show the reference a stop cites. Gap children opened before PL-076 are flagged only in the agent's prompt, not on screen. A handed-off feature that isn't a gap still silently drops its profile block when its snapshot revision is missing. Found by the PL-123 run and review, 2026-12-05.

## Desired behavior

Every place that lists an order's engineering references shows the pinned parent references too, older gap children are flagged on screen, and any missing snapshot revision stops the stage.

## Definition of done

```gherkin
Scenario: Pane shows the parent reference
  Given a gap child pinned to its parent's engineering reference
  When the person opens its work order
  Then the pane lists that parent reference with its owner
```
