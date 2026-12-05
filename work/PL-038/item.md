# PL-038: Verify agent sizing with recorded time and tokens

Enhancement
Category: Minor bugs
Serves: Better tools
Changes: flow agent sizing

## Desired behavior

```gherkin
Scenario: Size an option with a real agent
  Given a feature option needs sizing and a real agent is available
  When the agent sizes the option
  Then the option is marked small, normal or large
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Check run usage
  Given the real sizing run has completed
  When the owner reviews its result
  Then its recorded time and tokens are available with the result
```
