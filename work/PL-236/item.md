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
