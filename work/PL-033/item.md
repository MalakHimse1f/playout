# PL-033: Decide how outside submissions reach another machine

Enhancement

## Desired behavior

Decision needed: Should users on other machines keep sharing their report and update files themselves, or should Playout let them submit those directly?

```gherkin
Scenario: Review an outside handoff
  Given an outside agent on a different machine has a report or order update
  When the agent follows the chosen submission workflow
  Then the report or update reaches the intended Playout project
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Verify both kinds of submissions
  Given an agent on another machine submits a wrong-line report and an order update
  When the owner opens the project
  Then both submissions appear on the intended order through the chosen workflow
```
