# PL-490: The Make a demo card on the concepts canvas keeps its own Stop and live list beside Agent activity

Bug
Category: UI/UX
Parent: PL-237
Serves: Better tools
Changes: Concepts canvas/demo frame

## Current behavior

Found by the PL-237 run and review (2026-12-06). While Make a demo runs, its card on the concepts canvas (src/web/js/concepts/canvas.js, around line 296) shows its own list of what the agent is doing now and its own Stop button, beside Agent activity, which also lists and stops the job. That breaks the one-UI rule PL-237 applied to the Brief's autopilot card.

## Desired behavior

The Make a demo card says the demo is being made, with the steps done, and offers "Show in Agent activity", which opens the panel on the Make a demo job. Agent activity is the only place that lists what the job is doing and stops it.

## Definition of done

```gherkin
Scenario: Make a demo is stopped only from Agent activity
  Given Make a demo is running on a concept
  When the person looks at the concepts canvas
  Then the demo card has no Stop button and no live list
  When the person presses "Show in Agent activity"
  Then Agent activity opens with focus on the Make a demo job and its Stop
```
