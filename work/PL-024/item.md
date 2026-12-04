# PL-024: Start the next slice after sign-off

Enhancement

## Desired behavior

```gherkin
Scenario: Begin a new round
  Given slice 1 is signed off and slice 2 has work waiting
  When the user starts the next round
  Then slice 2 opens with a code summary that includes what was built in slice 1
```

## Desired user experience and UI

The signed-off slice offers an action to begin the next round. The completed slice compares its estimate with actual time and tokens and lets the user choose a follow-up date.

## Definition of done

```gherkin
Scenario: Record the outcome follow-up,the completed slice has an estimate and measured usage,the user views the result and sets a follow-up date,the estimate, actual time and tokens, and saved date are visible
  Given undefined
  When undefined
  Then undefined
```
