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

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): "waits on the person" is the part of Decide's "needs you" that holds whatever step the feature reached: an item it links has an Open D-NN the record does not answer itself. One function, `waitsOnPerson` in `src/core/record.js` beside `currentStep`, says it; Decide's step mark and the project page both read it. Decide's other "needs you" reasons (open facts, unchosen decisions, engineering holds) and other steps' marks stay inside the feature, since the step reached already says the feature is at Decide. Widening the rule is a change to that one function.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): the project page keeps the dots and the step label and adds a "Needs you" tag (the existing ink tag) after the label in the Reached column; its tooltip says a linked backlog question is open. `GET /api/projects/:id` sends `waits` next to `step`, read from only the linked items' D-NN files rather than the whole backlog.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): a record without `extra` or `choices` (a minimal one, `stage: {}`) reads as having no added decisions and no choices, in `allDecisions` and the path every effect reads, so every caller takes it.

## Definition of done

```gherkin
Scenario: Waiting feature on the project page
  Given a feature links an Open D-NN question
  When the person opens the project
  Then that feature is marked as waiting on them
```
