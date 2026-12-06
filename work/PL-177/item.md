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

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): `engineeringRefsForOrder` returns an order's own references, then the gap child's pinned parent references, for every order of the child, as the build prompt already listed them. The pane, the exported order, the backlog JSON, the build prompt and a stop's routing all read them there, so none adds them again. A gap opened from a gap pins its parent's pinned references under the id they were first cited by (`<grandparent>:eng-N`), with their owner.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the work-order pane gets an "Engineering records" section under the engineering stop, one line per reference: its title, "owned by <owner>", decided or open, "from the parent release" for a pinned one, and its id. It shows no link. A gap opened before PL-076 shows the existing dashed note there, saying it follows today's engineering settings and to stop for engineering on a conflict. The exported order names each reference's owner too, in brackets after its title.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a handed-off feature whose snapshot profile revision can no longer be read stops the stage and names the revision, gap or not. A handed-off feature with no profile revision in its snapshot has no profile to give and runs on. A feature not handed off yet, and not a gap, still falls back to the current profile when its pinned revision is gone, as before.

## Definition of done

```gherkin
Scenario: Pane shows the parent reference
  Given a gap child pinned to its parent's engineering reference
  When the person opens its work order
  Then the pane lists that parent reference with its owner
```
