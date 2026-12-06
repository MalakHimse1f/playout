# PL-429: A change made just after Playout's own save can be counted as Playout's own

Bug
Category: Minor bugs
Parent: PL-157
Serves: Better tools
Changes: flow settings transactions

## Current behavior

Found by the PL-157 run and review (2026-12-06). The revision recorded as Playout's own is read after the write lock is released, so an outside edit in that gap, or a replayed duplicate request, could be counted as Playout's own and its bytes carried over without a refusal.

## Desired behavior

The revision is taken inside the lock from the bytes Playout wrote and returned with the save's reply.

## Definition of done

```gherkin
Scenario: Outside edit right after a save
  Given Playout saved playout.json
  When an outside edit lands before the page records the save
  Then the open draft is refused for the outside edit
```
