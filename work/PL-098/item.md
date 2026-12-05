# PL-098: A refused transaction can be replayed over a newer edit

Bug

## Current behavior

In src/server/store.js recoverTransaction, a refused writeFileAtomic (on a file or the audit log) leaves the staged transaction with no rollback, and the next recoverTransactions call (made from many reads in profile-store.js and store.js) writes the refused content again. Found by the PL-057 run and review, 2026-12-05.

## Desired behavior

A refused transaction is dropped and rolled back, so later reads never write its content, as docs/REPOSITORY-FORMAT.md section 6 says.

## Definition of done

```gherkin
Scenario: Refused transaction stays refused
  Given a staged transaction whose file changed after it was staged
  When it is recovered and refused
  Then the newer file stays
  And later reads do not write the refused content
```
