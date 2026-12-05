# PL-023: Walk through built scenarios for sign-off

Enhancement

## Desired behavior

```gherkin
Scenario: Review built behavior
  Given scenario verdicts are available for a built slice
  When the reviewer starts sign-off
  Then they can step through the built scenarios beside their wireframes and record acceptance
```

## Desired user experience and UI

The walk-through pairs the built screen with its wireframe and names the scenario. The reviewer can advance through the slice from the same view.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the walk-through opens from "Walk through for sign-off" under Against the spec on the Backlog Review page and replaces that page until "Back to the review". Accept slice is enabled only when the slice is finished (every scenario met or accepted, checks pass) and the reviewer has opened every scenario in this walk. Any person seat can sign off; an agent cannot. The sign-off (record.sliceSignoff) holds for the review it answered: a new review or a build after it clears it. There is no take-back button yet.

## Definition of done

```gherkin
Scenario: Sign off after review
  Given the reviewer has compared the built scenarios with their wireframes
  When they accept the slice
  Then its sign-off is recorded and visible
```
