# PL-206: Backlog items made from a concept can't be opened from the project's Backlog list

Bug
Category: Serious bugs
Parent: PL-187
Serves: Better tools
Changes: Project page/backlog list

## Current behavior

PL-187 writes concept items as rows plus `work/<ID>/` folders, but the project page's Backlog list rows cannot be opened, so the written item.md and wireframe.html can only be read in the files. A concept also cannot be started in a project that already has a code folder, so concept backlogs only go to the project's own folder. Repository-specific heading rules (this repo refuses "Plan" or "Steps" headings in work/check.mjs) are invisible to Playout's writers. The proposal lives in the job's memory and is lost on a server restart. Found by the PL-187 run and review, 2026-12-05.

## Desired behavior

Rows in the project's Backlog list open their item (item.md rendered, wireframe shown); a concept can target a project with a code folder; the format rules Playout writes against are declared in the backlog's How this works section; the proposal survives a restart.

## Definition of done

```gherkin
Scenario: Open a written item
  Given a backlog written from a concept
  When I open its first row in the project's Backlog list
  Then I see the item's behavior, scenarios and wireframe
```
