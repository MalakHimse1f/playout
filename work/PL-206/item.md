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

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a row opens its item below the Backlog list in the same section (one reader, built on the existing item API `GET /api/projects/:p/backlog/:id` and its item-files route; the desktop had no item pane to reuse). The wireframe is shown from the item-files route in an iframe with `sandbox="allow-same-origin"` and no `allow-scripts`, so it loads its own styles with the visitor's session but no script in it ever runs; the route's own `sandbox` policy header says the same.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a concept can be started in a project with code folders. Make a backlog writes to the project's primary backlog, the first one the project page lists (the folder that is the project folder, or the first code folder of a project in Playout's home). Write backlog takes `repo`, a folder label, to write to another folder, and its reply names the folder written to as `repo`. Only the owner is told the folder's path on this machine.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the only format rule declared in "How this works" for now is the heading rule, one sentence a writer can parse simply: `- No heading uses the words Plan or Steps.` Make a backlog reads it from the target backlog, gives it to the agent and sends a title that breaks it back; Write backlog refuses (409) and writes nothing when an item would break it. This repository's BACKLOG.md declares it, and work/check.mjs reads it (Plan and Steps when it is missing).

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a finished proposal is kept beside its job on this machine, never in the repository, at `$PLAYOUT_HOME/state/<project>/features/<id>/backlog-proposals/<job>.json`, with the IDs it was written as, so Write backlog finds it after a restart and still writes it only once.

## Definition of done

```gherkin
Scenario: Open a written item
  Given a backlog written from a concept
  When I open its first row in the project's Backlog list
  Then I see the item's behavior, scenarios and wireframe
```
