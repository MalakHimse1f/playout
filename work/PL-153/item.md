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

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): one implementation in `src/server/store.js` (`stageTransaction`, `applyTransaction`) applies every transaction, `commitTransaction`'s and every settings save's (`settings-log.js` calls it), live or replayed after a crash. Each staged file is `[path, new text or null, { revision, text | base64 }]`, the revision and bytes the file had when it was staged (base64 only for bytes that are not UTF-8). A file whose new text Playout builds from what it holds (a feature's log, its record checked against a base revision, the request ledger) is staged with the bytes it was built from, so a change made after that read, even before staging, refuses the save.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a file changed since staging (neither its staged revision nor already the new bytes) refuses the whole transaction, not just that file, so a record and its log never part. The newer file stays, and what the transaction already wrote goes back to its bytes from staging time. A live save gets the usual 409; a crash leftover refused by a read no longer fails that read.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): "the log" is `recovery.log` beside the staged transactions under `$PLAYOUT_HOME/state/<project>/` (local only). It gets a plain sentence when a leftover is refused, when an interrupted put-back is finished, when a third writer's file is kept during a put-back, and when a leftover naming a file Playout does not write, or one that is not valid JSON, is dropped. That drop now applies to `commitTransaction` leftovers too; before, they failed every read.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the put-back is recorded by rewriting the staged file as `{ v: 2, id, files: [], putBack: [...] }` before anything goes back. A crash before that record is written counts as no refusal: it was never reported, so the next read checks again and either refuses or applies the save whole (after an audit log or history that another writer changed). The record names no files, audit entry or event, so an older Playout that finds it after a downgrade drops it without writing the refused save.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a transaction an older Playout staged (no revisions, under `.playout/` or `$PLAYOUT_HOME`) is still replayed once after the upgrade. The files as they are at recovery stand in for its staging-time revisions and bytes, the best that is known, so it is applied as before, and a put-back it needs is recorded like any other.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the Windows failure of "PL-100: a settings save cut short before local.json is written is replayed whole by the next read" is Windows-only and was left alone. The replay works, and `local.json` is written whole. On Windows, `path.resolve` turns the test's `/Volumes/Elsewhere/notes` into `C:\Volumes\Elsewhere\notes`, so the test's expected value doesn't match.

## Definition of done

```gherkin
Scenario: Crash mid-rollback
  Given a refused transaction has put back one of two files
  When Playout crashes and a later read runs recovery
  Then both files end in their pre-transaction state, and newer outside edits stay
```
