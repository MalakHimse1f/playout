# PL-263: The default step list and the stage-to-step map are each written out twice

Bug
Category: Minor bugs
Parent: PL-145
Serves: Better tools
Changes: flow feature steps

## Current behavior

Found by the PL-145 run (2026-12-05). The default step list is written in both `src/web/js/frame.js` and `src/core/record.js`, and the stage-to-step map in both `src/web/js/state.js` and `src/server/pipeline.js`, so the copies can drift apart.

## Desired behavior

Each list lives in one shared module that the server and the web code both read.

## Definition of done

```gherkin
Scenario: One source for steps
  Given the code under src
  When a test looks for the default step list and the stage-to-step map
  Then each is defined once and imported everywhere else
```
