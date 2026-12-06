# PL-500: At 1280 px the step tabs fold into the picker even with nothing running

Bug
Category: UI/UX
Parent: PL-371
Serves: Better tools
Changes: All screens/step tabs

## Current behavior

Found by the PL-371 run and review (2026-12-06). At 1280 px the step tabs fold into the picker even when nothing is running and Agent activity shows no title. The breadcrumbs can take up to 35% of the bar, and Ask and Share keep their words until 1200 px, so the tabs do not fit.

## Desired behavior

At 1280 px the step tabs stay as tabs when nothing is running, with the breadcrumbs, Ask and Share giving up room before the tabs fold.

## Definition of done

```gherkin
Scenario: Step tabs stay tabs at 1280 px
  Given nothing is running
  When I view a feature at 1280 px wide
  Then the step tabs are shown as tabs, not folded into the picker
```
