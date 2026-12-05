# PL-111: An outside history edit can be counted as Playout's own

Bug

## Current behavior

In src/server/store.js appendChecked records its own revision before checking the append, and src/server/live.js flush counts an outside write followed by Playout's own append as Playout's, so an outside edit to log.jsonl stays hidden until the running job ends. Found by the PL-060 run and review, 2026-12-05.

## Desired behavior

Only bytes Playout itself wrote count as its own; an outside log edit is shown within two seconds even when Playout appends right after.

## Definition of done

```gherkin
Scenario: Outside log edit next to Playout's own append
  Given a job is running on a feature
  When an outside edit appends to log.jsonl just before Playout appends
  Then the open feature refreshes within two seconds
```
