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

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the checked screens reply lives on this machine only, as `$PLAYOUT_HOME/state/<project>/features/<id>/concept-changes/<n>.json`, one per concept, and a retry takes it only for the same words and elements on the concept as it was when checked (a hash of its concept.json, screens, spec.md and demo), after the current drawing checks pass it again.
Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): it is kept from the moment the screens pass their checks until the change lands, so a stopped rebuild or a restart is retried the same way; another change, an applied Undo and any Make a demo (at its start, whatever its outcome) remove it.
Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the failed change says "Its changed screens are kept, so trying again rebuilds only the demo.", and the retry's line in Ask and its job status say "Rebuilding only the demo of <concept>: its changed screens were checked by the last try"; the Try again button keeps its name.

## Definition of done

```gherkin
Scenario: Retry after the rebuild failed
  Given a change's screens were returned and checked but its demo rebuild failed
  When the person retries the change
  Then only the demo rebuild runs
```
