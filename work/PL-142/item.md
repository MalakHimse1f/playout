# PL-142: Visual direction checks miss some of the guide's limits

Bug
Category: Moderate bugs
Parent: PL-089
Serves: Better tools
Changes: flow visual check

## Current behavior

Since PL-089 the visual check measures text on background and surface, but the sample also draws accent nav text on the background and other nav items at 70% opacity (`src/web/js/visual/sample.js` ~49), neither measured. The guide limits a skill's `why` to 20 words and a direction to one to four sample items; the validator checks neither (`src/core/validate.js` ~960). Found by the PL-089 run and review, 2026-12-05.

## Desired behavior

Every text color the sample draws is measured at its drawn opacity, and the skill `why` and sample item limits are enforced as the guide states.

## Definition of done

```gherkin
Scenario: Hard-to-read accent nav
  Given a direction whose accent fails 4.5:1 on its background
  When the output is checked
  Then it is refused with the accent pair named
```
