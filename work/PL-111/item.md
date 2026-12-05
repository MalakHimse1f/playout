# PL-111: An outside history edit can be counted as Playout's own

Bug

## Current behavior

In src/server/store.js appendChecked records its own revision before checking the append, and src/server/live.js flush counts an outside write followed by Playout's own append as Playout's, so an outside edit to log.jsonl stays hidden until the running job ends. Found by the PL-060 run and review, 2026-12-05.

## Desired behavior

Only bytes Playout itself wrote count as its own; an outside log edit is shown within two seconds even when Playout appends right after.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a log.jsonl that this server process has not written since it started counts as outside on its first append, because Playout cannot tell who wrote its earlier bytes. While a job runs, that costs one extra refresh of the open feature per log after a restart. A brand-new log counts as Playout's own. To change it, trust an unknown log in `appendChecked` in src/server/store.js.

## Definition of done

```gherkin
Scenario: Outside log edit next to Playout's own append
  Given a job is running on a feature
  When an outside edit appends to log.jsonl just before Playout appends
  Then the open feature refreshes within two seconds
```
