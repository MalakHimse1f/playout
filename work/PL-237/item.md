# PL-237: The Brief page keeps its own Autopilot Stop beside Agent activity

Bug
Category: UI/UX
Parent: PL-229
Serves: Better tools
Changes: Concept/Brief autopilot card

## Current behavior

Found by the PL-229 review (2026-12-05). On a concept's Brief page the "Autopilot is working" card lists the same autopilot job as the Agent activity control in the top bar, with its own Stop. Lane asked for one UI per piece of information: the same job now shows in two places with two Stops.

## Desired behavior

The Brief page shows that autopilot is working and links to Agent activity for details and Stop. Agent activity is the only place that lists the job and stops it.

## Definition of done

```gherkin
Scenario: One place stops autopilot
  Given autopilot is running on a concept
  When I open its Brief page
  Then the page says autopilot is working and offers "Show in Agent activity"
  And the only Stop for the job is in Agent activity
```
