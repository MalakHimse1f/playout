# PL-519: At 360 px the "How autopilot works" sheet covers the lower half of the Brief

Bug
Category: UI/UX
Parent: PL-396
Serves: Better tools
Changes: Concept/Brief autopilot card

## Current behavior

Found by the PL-396 run and review (2026-12-06). At 360 px the "How autopilot works" sheet covers the lower half of the Brief, so the autopilot card and its note are hidden behind it.

## Desired behavior

At 360 px the "How autopilot works" sheet opens only when asked and can be closed, and the Brief and its autopilot card can be read while it is closed.

## Definition of done

```gherkin
Scenario: The Brief is readable at 360 px
  Given a feature open on the Brief
  When the page is 360 px wide
  Then the autopilot card is not covered by the "How autopilot works" sheet
```
