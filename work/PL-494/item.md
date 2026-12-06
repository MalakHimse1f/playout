# PL-494: Focus is lost from Show in Agent activity when an autopilot step finishes

Bug
Category: Minor bugs
Parent: PL-237
Serves: Better tools
Changes: Concept/Brief autopilot card

## Current behavior

Found by the PL-237 run and review (2026-12-06). If an autopilot step finishes while keyboard focus is on the Brief's "Show in Agent activity" button, the card is drawn again and focus drops to the page.

## Desired behavior

Focus stays on "Show in Agent activity" when the card is drawn again.

## Definition of done

```gherkin
Scenario: Focus survives a finished step
  Given autopilot is running and focus is on "Show in Agent activity"
  When an autopilot step finishes
  Then focus is still on "Show in Agent activity"
```
