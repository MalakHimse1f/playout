# PL-153: Transaction recovery can still lose or overwrite edits after a crash

Bug
Category: Serious bugs
Parent: PL-098
Serves: Better tools
Changes: flow transaction recovery

## Current behavior

In `src/server/store.js` (and `settings-log.js` alike): a crash during a refused transaction's put-back (~842-848) leaves files half rolled back with no record to finish; a third writer during the put-back stops the loop and replaces the original error (~847); replaying a crash leftover reads the old bytes at recovery time, not staging time (~828), so the put-back can't restore the pre-transaction state; and a staged transaction is replayed after a crash without checking whether each file changed since it was staged, so it can overwrite a newer outside edit. Found by the PL-098 run and review, 2026-12-05.

## Desired behavior

Staged transactions store each file's revision and prior bytes; recovery refuses to replay over a changed file, and a put-back is itself recorded so a crash mid-rollback is finished on the next read.

## Definition of done

```gherkin
Scenario: Crash mid-rollback
  Given a refused transaction has put back one of two files
  When Playout crashes and a later read runs recovery
  Then both files end in their pre-transaction state, and newer outside edits stay
```
