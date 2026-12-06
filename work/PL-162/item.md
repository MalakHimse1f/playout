# PL-162: The project page doesn't show a feature waiting on a backlog question

Bug
Category: Serious bugs
Parent: PL-105
Serves: Better tools
Changes: Project page/feature list

## Current behavior

Since PL-105 Decide's step shows "needs you" inside the feature while a linked D-NN question is open, but the project page's feature list (`src/web/js/views/project.js` ~141) shows only the step reached, so the feature looks idle there. A minimal record with `stage: {}` makes `allDecisions` (`src/core/record.js` ~133) throw "Cannot read properties of undefined (reading 'decisions')" from `featureTargetIds`. Found by the PL-105 run and review, 2026-12-05.

## Desired behavior

The project page marks a feature that waits on the person, including an open linked backlog question, and a record with an empty stage does not throw.

## Definition of done

```gherkin
Scenario: Waiting feature on the project page
  Given a feature links an Open D-NN question
  When the person opens the project
  Then that feature is marked as waiting on them
```
