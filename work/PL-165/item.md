# PL-165: Some Linux and lowercase machine paths stay in shared check commands

Bug
Category: Minor bugs
Parent: PL-113
Serves: Better tools
Changes: flow machine paths

## Current behavior

Since PL-113, a path after `,` `@` `[` `{` `+`, a flag such as `-I`, or inside quoted `/…/` counts as a machine path only if its first folder is in `HOST_ROOTS` (`src/core/folders.js` ~14, used at `src/server/migrate.js` ~64). That covers a Mac's root, but `cc -I/media/usb/x`, `cc -L/lib/x`, `a.js,/media/x`, `curl -d @/run/x`, `ls "/media/"`, `cp "/workspace/" x` and lowercase `cc -I/users/x` now stay in the shared playout.json. A drive letter after a comma (`s,a:/b,`) still goes to local.json. Found by the PL-113 run and review, 2026-12-05.

## Desired behavior

These spots use the existing `hostRoot` check (`migrate.js` ~236), which also accepts folders that exist at this machine's root, and match folder names without regard to case.

## Definition of done

```gherkin
Scenario: Linux media path in a flag
  Given a check command cc -I/media/usb/include
  When project settings are saved
  Then the path goes to local.json
```
