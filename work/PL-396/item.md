# PL-396: A killed autopilot run says running forever

Bug
Category: Moderate bugs
Parent: PL-209
Serves: Better tools
Changes: flow autopilot

## Current behavior

Found by the PL-209 run and review (2026-12-06). After an autopilot run is killed, its `run.json` still says `running` (with live lines) forever; nothing marks it stopped on start, even though PL-209 now cleans up its `.drawing/` folder.

## Desired behavior

On start, a run whose process is gone is marked stopped with a plain note.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): while a run goes on, its Playout process (pid and host) is named in `autopilot/.running.json`, a local-only file (the review moved it out of run.json, a tracked file, which holds no machine facts under docs/REPOSITORY-FORMAT.md section 5), removed when it ends. On start, the recovery that settles `.drawing/` and `.replaced/` leaves a run alone when this process runs it, when `.running.json` names a live process on this machine (another Playout on the same folder), or when it names another machine (it cannot be told); otherwise a run that says running is marked stopped. A run with no `.running.json` was written before this change, or cloned while it ran, and is marked stopped. A process id reused by an unrelated program keeps a run marked running until that program ends; that is the safe side.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the note says what is true: "Playout stopped while this run was going." then "The concepts on the canvas are kept." or "No concepts were kept." Concepts a killed run had finished in `.drawing/` are still removed on start, as PL-209 does, even when there were none before (unlike a Stop, which keeps them then).

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a project added to a running Playout has its runs settled the same way when it is added (settleRun alone, not the concept swap recovery, so nothing of a job in progress is touched). The start-up line reads "Playout found an interrupted autopilot run in <feature> and marked it stopped."

## Definition of done

```gherkin
Scenario: Start after a killed run
  Given an autopilot run was killed while drawing
  When Playout starts
  Then the run shows as stopped, not running
```
