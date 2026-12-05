# PL-035: Verify a full automatic fix and re-review with real agents

Enhancement
Category: Minor bugs
Serves: Better tools
Changes: flow review fixes

## Desired behavior

```gherkin
Scenario: Review finds a missed scenario
  Given a real build has automatic fixes enabled and its review finds a reproducible miss
  When the review sends the work back for a fix
  Then a builder receives the miss and a fresh review runs after the attempt
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Read the new verdict
  Given the real fix attempt and re-review finish
  When the owner reads the review evidence
  Then it shows the initial verdict, the fix attempt and the verdict and checks from the new review
```
