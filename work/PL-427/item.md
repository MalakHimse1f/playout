# PL-427: Playout's own-save record misses other tabs and grows while the page stays open

Bug
Category: Minor bugs
Parent: PL-157
Serves: Better tools
Changes: Settings/draft

## Current behavior

Found by the PL-157 run and review (2026-12-06). A playout.json save from another tab of the same app isn't recorded in `src/web/js/settings/own-writes.js`, so it still refuses a draft open in this tab. The record also grows for as long as the page stays open.

## Desired behavior

Tabs share the record, and it keeps only moves newer than the oldest open draft.

## Definition of done

```gherkin
Scenario: Save in another tab
  Given a settings draft is open in one tab
  When the same app saves playout.json in another tab
  Then the draft is not refused
```
