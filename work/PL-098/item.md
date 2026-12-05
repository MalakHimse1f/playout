# PL-098: A refused transaction can be replayed over a newer edit

Bug

## Current behavior

In src/server/store.js recoverTransaction, a refused writeFileAtomic (on a file or the audit log) leaves the staged transaction with no rollback, and the next recoverTransactions call (made from many reads in profile-store.js and store.js) writes the refused content again. Found by the PL-057 run and review, 2026-12-05.

## Desired behavior

A refused transaction is dropped and rolled back, so later reads never write its content, as docs/REPOSITORY-FORMAT.md section 6 says.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): "refused" means writeFileAtomic reports `changed-while-saving` (another writer wrote right after a rename), the same rule settings-log.js recoverOne uses. Any other error (lock lost, disk full) still leaves the staged transaction for the next read to replay. A transaction left by a crash is still replayed without comparing each file to the revision it was staged against; that is a separate gap.

## Definition of done

```gherkin
Scenario: Refused transaction stays refused
  Given a staged transaction whose file changed after it was staged
  When it is recovered and refused
  Then the newer file stays
  And later reads do not write the refused content
```
