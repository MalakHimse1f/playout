# PL-027: Offer deeper estimates based on repository evidence

Enhancement

## Desired behavior

```gherkin
Scenario: Ask for a deeper estimate
  Given a project with code has a first estimate
  When the user opts into a deeper estimate for a chosen agent count
  Then Playout uses repository evidence to estimate time and cost for that count
```

## Desired user experience and UI

The deeper pass is optional and lets the user specify the agent count. The project keeps the estimate with its actuals when they become available.

## Definition of done

```gherkin
Scenario: Compare estimate and actuals,a project has a deeper estimate and recorded usage from a completed slice,the user opens the project’s estimates,the estimate and actual time and cost are available for that project
  Given undefined
  When undefined
  Then undefined
```
