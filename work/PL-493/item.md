# PL-493: The Brief page says autopilot is running twice

Bug
Category: UI/UX
Parent: PL-237
Serves: Better tools
Changes: Concept/Brief autopilot card

## Current behavior

Found by the PL-237 run and review (2026-12-06). While autopilot runs, the Brief shows a disabled "Running" button on the brief card and also the "Autopilot is working" card, so the page says the same thing twice.

## Desired behavior

The Brief says autopilot is running once, on the "Autopilot is working" card.

## Definition of done

```gherkin
Scenario: Autopilot running is said once
  Given autopilot is running on a concept
  When the person opens the Brief
  Then the "Autopilot is working" card shows
  And there is no disabled "Running" button on the brief card
```
