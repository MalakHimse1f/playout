# PL-016: Phone-width toasts can cover step actions

Bug

## Current behavior

A toast can sit over a step’s bottom buttons for up to eight seconds on a narrow browser. Layout already offsets toasts when the floating Comment button is present.

## Desired behavior

Place toasts where users can still read and use the step’s actions.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a toast keeps its usual place unless that place would cover a step's bottom actions (`.sec-act`, or Backlog's selected-orders bar). Then it rises to just above them, over the panel's text. Moving toasts to the top, as Decide does on a phone, was rejected for the other steps because it covers Layout's toolbar and pose controls. The height is measured once when the toast shows.

## Definition of done

```gherkin
Scenario: Toast with bottom actions
  Given a narrow step has actions at the bottom
  When a toast with or without an action appears
  Then the step actions stay visible and operable while the toast is shown
```
