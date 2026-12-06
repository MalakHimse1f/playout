# PL-462: Make a demo while the autopilot draws a concept says it has no screens instead of what is running

Bug
Category: Minor bugs
Parent: PL-397
Serves: Better tools
Changes: flow Make a demo

## Current behavior

Found by the PL-397 run and review (2026-12-06). Pressing Make a demo while the autopilot is still drawing that concept says "This concept has no screens yet: draw them first." The screen check runs before the check for a running job, so the plain-words busy refusal never shows.

## Desired behavior

While a job runs on the feature, Make a demo is refused with the plain-words busy refusal, whatever the concept's screens.

## Definition of done

```gherkin
Scenario: Make a demo during autopilot drawing
  Given the autopilot is drawing concept 1
  When the owner presses Make a demo on concept 1
  Then the refusal says what Playout is still doing
```
