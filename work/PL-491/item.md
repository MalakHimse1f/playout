# PL-491: The Brief's refactor research card keeps its own Stop beside Agent activity

Bug
Category: UI/UX
Parent: PL-237
Serves: Better tools
Changes: Concept/Brief refactor card

## Current behavior

Found by the PL-237 run and review (2026-12-06). While refactor research runs, the Brief shows refactorPanel with its own Stop (the onStop passed in src/web/js/steps/brief.js), beside Agent activity, which also lists and stops the job. PL-237 removed the same duplicate from the autopilot card.

## Desired behavior

The refactor research card says the research is running and offers "Show in Agent activity", which opens the panel on that job. Agent activity is the only place that stops it.

## Definition of done

```gherkin
Scenario: Refactor research is stopped only from Agent activity
  Given refactor research is running on a concept
  When the person opens the Brief
  Then the refactor research card has no Stop button
  When the person presses "Show in Agent activity"
  Then Agent activity opens with focus on the refactor research job and its Stop
```
