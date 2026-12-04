# PL-008: Work orders can use implementation instructions as done criteria

Bug

## Current behavior

Planning asks for observable behavior, but a line that prescribes how to build can still appear as a done criterion in an exported order.

## Desired behavior

Done criteria describe observable behavior. Project constraints stay available as constraints.

## Definition of done

```gherkin
Scenario: Implementation instruction in a done line
  Given a planner submits a done line prescribing a mechanism
  When the work order is accepted and exported
  Then its done criteria describe observable behavior and any applicable project constraint remains visible
```
