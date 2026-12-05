# PL-105: Open linked backlog questions don't mark Decide as waiting

Bug

## Current behavior

Decide's step status ignores open linked D-NN questions, so an open backlog question does not show Decide as needing the person. Found by the PL-058 run and review, 2026-12-05.

## Desired behavior

Decide shows as needing the person while any linked D-NN question is open.

## Definition of done

```gherkin
Scenario: Open linked question marks Decide
  Given a feature links an Open D-NN question
  When the person opens the project
  Then Decide shows as needing them
```
