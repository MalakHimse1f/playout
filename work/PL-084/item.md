# PL-084: Some outside reports are never shown

Bug

## Current behavior

Found by the PL-031 review, 2026-12-05:
- An unreadable report that names only a feature, with no `order:`, is never shown, because the order section filters on `r.order === item.id`.
- A report file that is too large or not a regular file is skipped without a word (`src/server/reports.js` ~33).

## Desired behavior

Every report file in the reports folder is either shown on its order or listed in the slice summary, with the reason it couldn't be placed or read.

## Definition of done

```gherkin
Scenario: Report without an order
  Given a report file names a feature but no order, or is too large to read
  When the owner opens the feature's Backlog summary
  Then the report is listed there with why it could not be placed or read
```
