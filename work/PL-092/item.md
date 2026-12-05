# PL-092: Build work trees lack ignored files the checks need

Bug

## Current behavior

A fresh build work tree has no node_modules, .env or other files git ignores, so project checks that pass in the owner's folder can fail there and the item is never offered for merge. Found by the PL-047 run and review, 2026-12-05.

## Desired behavior

Builds in a work tree can run the same checks as the owner's folder, through a setup step or by linking ignored files, and the build note says what was done.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): option (a) only. Each folder can have a setup command (`checks.setup` for the first folder, `checks.folders.<label>.setup` for another; Setup in Settings, Checks), empty by default. It runs in that folder of a new build work tree before the agent starts, with `PLAYOUT_OWNER_DIR` set to the owner's folder, once per work tree (again when the command changes or last failed); a failure stops the build before any agent is paid. Playout links and copies nothing itself, so a `.env` reaches the work tree only through the owner's own command, which the build note names. With no setup command the build note says ignored files such as node_modules and .env are not in the work tree. Phone builds of backlog items run the same command.

## Definition of done

```gherkin
Scenario: Checks pass in the work tree
  Given a project whose checks need installed packages ignored by git
  When a build runs in its own work tree
  Then the project checks run as they do in the owner's folder
```
