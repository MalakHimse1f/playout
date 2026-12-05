# PL-164: Own-write tracking lacks tests for its edge cases

Bug
Category: Minor bugs
Parent: PL-111
Serves: Better tools
Changes: flow own-write tracking

## Current behavior

Since PL-111 an outside edit to log.jsonl is shown even when Playout appends right after, but only an outside line written before Playout's append is tested (`test/http/live.test.js` ~155), with a fake file watcher. Not tested: an outside write between Playout's size check and its append (the append check fails and flags the log), the first append after a restart counting as outside, and the two-second limit against a real server with a running job. With two watchers in one process only the first shows the flagged edit (only reachable in tests). Found by the PL-111 run and review, 2026-12-05.

## Desired behavior

The own-write tracking's edge cases are each covered by a test, including one against a real running server.

## Definition of done

```gherkin
Scenario: Outside write between check and append
  Given a job is running on a feature
  When an outside edit lands between Playout's check and its append
  Then the open feature refreshes within two seconds
```
