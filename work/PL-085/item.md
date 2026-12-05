# PL-085: Report and update files are never cleared

Bug

## Current behavior

Taken order updates and settled (kept or dismissed) wrong-line reports stay in `.playout/reports/` and `.playout/updates/` forever. Readers only read the first 500 files. Since PL-033, the share-link submission routes refuse new files once a project holds 500. A busy project eventually stops accepting outside submissions, and nothing in Playout can clear old ones. Found by the PL-033 run and review, 2026-12-05.

## Desired behavior

Taken updates and settled reports move out of the waiting folders, kept for history but no longer counted, so new submissions keep working.

## Definition of done

```gherkin
Scenario: Busy project keeps accepting
  Given a project has taken hundreds of updates and settled hundreds of reports
  When an outside agent submits a new report or update
  Then it is accepted and shown, and the settled ones remain visible in history
```
