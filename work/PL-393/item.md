# PL-393: The opened-before-pinning flag is wrong for some gaps

Bug
Category: Moderate bugs
Parent: PL-177
Serves: Better tools
Changes: Backlog/work order pane

## Current behavior

Found by the PL-177 run and review (2026-12-06). A feature made through `POST /features` with an `origin` never gets a pinned engineering context, so the pane and prompt say it was opened before Playout kept engineering context even when it was made today (no UI sends `origin` yet). A gap opened from a gap that was itself opened before PL-076 gets a pinned context with no grandparent references and is not flagged.

## Desired behavior

A gap is flagged exactly when its pinned context is missing or incomplete, whatever path made it.

## Definition of done

```gherkin
Scenario: Gap of an older gap
  Given a gap opened before engineering references were pinned
  When a gap is opened from it
  Then the new gap is flagged as missing its grandparent references
```
