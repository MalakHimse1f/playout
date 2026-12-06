# PL-369: Playout's own bookkeeping files are counted as exported files and served as feature files

Bug
Category: Minor bugs
Parent: PL-169
Serves: Better tools
Changes: flow export

## Current behavior

Found by the PL-169 run and review (2026-12-06). `out/orders-out-of-date.json`, like `generated.json`, is counted in the export's "Exported N files" toast and served by the files route.

## Desired behavior

Bookkeeping files are not counted as exported files and are not listed or served as feature files.

## Definition of done

```gherkin
Scenario: Export count
  Given a feature exports 4 files
  When the owner exports
  Then the toast says Exported 4 files
```
