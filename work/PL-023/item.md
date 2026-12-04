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

## Definition of done

```gherkin
Scenario: Sign off after review
  Given the reviewer has compared the built scenarios with their wireframes
  When they accept the slice
  Then its sign-off is recorded and visible
```
