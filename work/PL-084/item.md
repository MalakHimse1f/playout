# PL-084: Some outside reports are never shown

Bug

## Current behavior

Found by the PL-031 review, 2026-12-05:
- An unreadable report that names only a feature, with no `order:`, is never shown, because the order section filters on `r.order === item.id`.
- A report file that is too large or not a regular file is skipped without a word (`src/server/reports.js` ~33).

## Desired behavior

Every report file in the reports folder is either shown on its order or listed in the slice summary, with the reason it couldn't be placed or read.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a file Playout does not read (over 64 KB, not a file, a link, a name it does not read) or one no feature claims (it names neither, a feature that is not in the project, or an order in no feature's plan) cannot be tied to a feature, so every feature's Backlog summary lists it, with its reason and "Fix or remove the file in .playout/reports/ to clear it." It has no Dismiss or Keep button (the server answers 400): answering it on one feature would leave it open on the others. A readable report that names this feature but no order of its plan is listed in the same summary list, also without buttons. Reading the head of a large file to place it, or a project-wide answer, can be added later without changing stored reports.

## Definition of done

```gherkin
Scenario: Report without an order
  Given a report file names a feature but no order, or is too large to read
  When the owner opens the feature's Backlog summary
  Then the report is listed there with why it could not be placed or read
```
