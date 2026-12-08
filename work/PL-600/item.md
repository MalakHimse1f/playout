# PL-600: The project write lock can go stale during a slow checkout under it

Bug
Category: Minor bugs
Parent: PL-418
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-418 run and review of PR #7 (2026-12-08). The project write lock (`src/server/store.js`) is taken to be stuck after 10 seconds without a refresh. A slow git checkout under the lock, such as a merge back with large files, does not refresh it, so the command line can take the lock and write a status that the checkout then overwrites.

## Desired behavior

A holder keeps its lock fresh while a long step runs under it, so the lock is taken over only from a holder that has really stopped.

## Definition of done

```gherkin
Scenario: Slow checkout
  Given a merge back holds the write lock for 30 seconds
  When playout answer tries to write meanwhile
  Then it waits until the merge back releases the lock
```
