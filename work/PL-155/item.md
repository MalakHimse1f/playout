# PL-155: Project setup can leave local.json without playout.json

Bug
Category: Minor bugs
Parent: PL-099
Serves: Better tools
Changes: flow project setup

## Current behavior

Project setup (`src/server/store.js` ~397) writes local.json before playout.json, so a crash in between leaves this Mac's local.json with no playout.json beside it. Since PL-099 a local-only settings save still writes local.json directly, with no transaction or history entry. Found by the PL-099 runner, 2026-12-05.

## Desired behavior

Project setup writes both files so a crash leaves neither or both, and local-only saves are guarded like shared ones.

## Definition of done

```gherkin
Scenario: Crash during project setup
  Given Playout crashes after writing local.json during setup
  When the owner opens the folder again
  Then setup offers to finish, and no half-made project is shown
```
