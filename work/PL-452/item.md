# PL-452: A failed Make a demo write and an Autopilot failure still show the raw file system message

Bug
Category: Minor bugs
Parent: PL-234
Serves: Better tools
Changes: flow save errors

## Current behavior

Found by the PL-234 review (2026-12-06). PL-234 cut machine paths from the error a concept that cannot be saved shows, but "The prototype was not written: ..." (src/server/concept-app.js about line 99) and "Autopilot failed: ..." (src/server/autopilot.js about line 214) still show the file system's raw message, which can hold machine paths.

## Desired behavior

Both messages show only the error code, such as EPERM, and no machine paths, as a failed concept save does.

## Definition of done

```gherkin
Scenario: Make a demo cannot write its prototype
  Given writing the prototype fails with EPERM on a path in the user's home folder
  When the Make a demo run ends
  Then its error names EPERM
  And it shows no machine path
```
