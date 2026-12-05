# PL-102: Desktop never shows repository backlog rows or their conflicts

Bug

## Current behavior

The desktop web app loads repository backlogs into state.backlogs but never shows them, so a row's conflict and readOnly reach only the phone and API clients. Found by the PL-059 run and review, 2026-12-05.

## Desired behavior

The desktop shows repository backlog rows with their status, conflicts and read-only state.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the rows show on the project page, as a "Backlog" section under Features, one per code folder that has a BACKLOG.md (the folder label is named when there is more than one). It reuses the features list's rows, the status `tag` and the backlog's yellow warning box. Each row shows its ID, title, summary and status. A read only row gets a "Read only" chip, a yellow fill and "Conflict. <its problems>. Playout does not change it until the file is fixed.", the same words Decide uses for a linked decision in conflict. A read only BACKLOG.md gets one notice above its rows. The section only shows. Changing a status or answering a decision from the desktop is left for a later item. The Backlog step in a feature's workspace was not used because it holds a feature's build plan, not the repository's file.

## Definition of done

```gherkin
Scenario: Conflict visible on the desktop
  Given a backlog row is read only with a problem
  When the person opens the project on the desktop
  Then the row and its problem are shown
```
