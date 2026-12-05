# PL-085: Report and update files are never cleared

Bug

## Current behavior

Taken order updates and settled (kept or dismissed) wrong-line reports stay in `.playout/reports/` and `.playout/updates/` forever. Readers only read the first 500 files. Since PL-033, the share-link submission routes refuse new files once a project holds 500. A busy project eventually stops accepting outside submissions, and nothing in Playout can clear old ones. Found by the PL-033 run and review, 2026-12-05.

## Desired behavior

Taken updates and settled reports move out of the waiting folders, kept for history but no longer counted, so new submissions keep working.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): an answered report (corrected, taken to its decision or drawing, kept or dismissed) moves to `.playout/reports/settled/` and a taken update to `.playout/updates/taken/`, by a hard link then removing the old name; a clash takes `<name>-N` unless the bytes are the same. Moves happen when reports are listed or answered, when a feature takes updates in, and before a submission counts the folder. A file moves only when its words match what the answer or the taken update kept (order, spec, line, happened, fix, by for a report; order, spec, status, did, checks, why for an update) and it names no other feature, so a reused name such as report.md never moves another feature's new file. Where hard links are refused the file is copied, flushed, then removed. History is shown from the copy of the report the record keeps (now with its error and time written), not by reading the moved files, so the history folders can grow without a cap. A waiting folder past 500 files says "N more files in .playout/<folder>/ were not read" in the slice summary.

## Definition of done

```gherkin
Scenario: Busy project keeps accepting
  Given a project has taken hundreds of updates and settled hundreds of reports
  When an outside agent submits a new report or update
  Then it is accepted and shown, and the settled ones remain visible in history
```
