# PL-514: The open feature's ended run row says how long it took while other ended rows say how long ago

Bug
Category: Minor bugs
Parent: PL-236
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-236 run and review (2026-12-06). The open feature's ended run row in Agent activity shows how long the run took ("0s"), while the other ended rows say how long ago they ended ("just now").

## Desired behavior

Every ended row in Agent activity says how long ago it ended, the open feature's run included.

## Definition of done

```gherkin
Scenario: The open feature's ended run says how long ago
  Given the open feature's run has just ended
  When the person opens Agent activity
  Then its row says "just now" like the other ended rows
```
