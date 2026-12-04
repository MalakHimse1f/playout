# PL-016: Phone-width toasts can cover step actions

Bug

## Current behavior

A toast can sit over a step’s bottom buttons for up to eight seconds on a narrow browser. Layout already offsets toasts when the floating Comment button is present.

## Desired behavior

Place toasts where users can still read and use the step’s actions.

## Definition of done

```gherkin
Scenario: Toast with bottom actions
  Given a narrow step has actions at the bottom
  When a toast with or without an action appears
  Then the step actions stay visible and operable while the toast is shown
```
