# PL-589: Saves made as transactions also give back question files whose link they drop

Enhancement
Category: Enhancements
Parent: PL-385
Serves: Better tools
Changes: Decide/linked questions

## Desired behavior

Found by the PL-385 run and review of PR #6 (2026-12-08). Normal record saves give back a question file whose record link was dropped, but saves made as a transaction (operations sent with a request ID) skip it. No transaction drops a link today, so a future one would bring PL-385 back without notice. Transactions give files back the same way, or a test pins which operations may drop links.

```gherkin
Scenario: Transaction drops a link
  Given a transaction operation that removes a decision linked with authority record to D-01
  When it runs
  Then D-01 is Open again and no longer marked as Playout's view
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Transaction gives back
  Given a decision linked with authority record to D-01
  When a transaction removes that decision
  Then D-01 is Open again and no longer marked as Playout's view

Scenario: Guard for new operations
  Given the list of transaction operations
  When a new operation that can drop a record link is added without giving files back
  Then a test fails
```
