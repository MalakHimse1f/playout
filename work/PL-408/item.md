# PL-408: Retrying a change whose demo rebuild failed pays for the screens again

Bug
Category: Moderate bugs
Parent: PL-211
Serves: Better tools
Changes: flow concept change

## Current behavior

Found by the PL-211 run and review (2026-12-06). Since PL-211 a change on a concept with a demo is two agent runs: the screens, then a demo rebuild that asks only for taps. When step 2 fails, a retry runs step 1 again and pays for it again.

## Desired behavior

A checked step 1 reply is kept for the retry, so a retry repeats only the demo rebuild.

## Definition of done

```gherkin
Scenario: Retry after the rebuild failed
  Given a change's screens were returned and checked but its demo rebuild failed
  When the person retries the change
  Then only the demo rebuild runs
```
