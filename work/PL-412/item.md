# PL-412: What transaction recovery refused or kept is never shown in the app

Bug
Category: UI/UX
Parent: PL-153
Serves: Better tools
Changes: Project/notices

## Current behavior

Found by the PL-153 run and review (2026-12-06). Since PL-153 recovery writes plain sentences to `recovery.log` under `$PLAYOUT_HOME/state/<project>/` when it refuses a save after a crash or keeps a newer file, but nothing in the app shows them, so the owner never learns a save was not applied.

## Desired behavior

The project page shows the owner a notice for each recovery event until it is dismissed (owner only).

## Definition of done

```gherkin
Scenario: A save refused after a crash
  Given recovery refused a staged save because a file changed since
  When the owner opens the project
  Then a notice says which save was not applied and why
```
