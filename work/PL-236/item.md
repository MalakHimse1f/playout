# PL-236: An ended run in Agent activity is named after its last stage, "Writing the outputs"

Bug
Category: Moderate bugs
Parent: PL-229
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found in the PL-229 real run (2026-12-05). A feature run's row takes its label from the stage it is on (src/server/activity.js `KINDS.run`). Every run ends in the export stage, so once it ends its row in Agent activity reads "Writing the outputs" whatever it did: a research run, a facts run and a run that drafted decisions all look the same under Recently, and several of them in a row cannot be told apart.

## Desired behavior

An ended run's row names what the run did, by its first and last stages as the feature page says them ("Ground to Research", "Facts"), and keeps the outcome beside it. A running run still names the stage it is on.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the name comes from one function, `runName` in src/web/js/backlog/progress.js, which already held the stage names the feature's own run is told in ("Ground to Research done"); the server imports it, so a row reads the same from the server's list and from the open feature's job. A run that stopped or failed in a stage counts that stage ("Ground to Layout", then "Failed: ..."). A run that ended waiting for people is named by the stages it ran ("Ground to Facts"), or, when it ran none, by the stage it waits before ("Decisions", then "Waiting before Decisions: ..."), never "Writing the outputs" or "Drafting the decisions".

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): in the panel the open feature's run is named like any other row (the stage it is on while it runs, "Researching"; what it ran once it has ended) and its line starts with how it ended ("Done · 12k tokens", "Failed: ..."). The top bar's control keeps the shorter strip words, "Ground to Research done", because it has no second line for the outcome.

## Definition of done

```gherkin
Scenario: A finished run says what it ran
  Given a run from Ground to Research has ended
  When I open Agent activity
  Then its row is named "Ground to Research" and says it is done
  And it is not named "Writing the outputs"

Scenario: A running run says its stage
  Given a run is on Research
  When I open Agent activity
  Then its row is named "Researching"
```
