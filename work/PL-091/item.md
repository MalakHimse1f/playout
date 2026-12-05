# PL-091: Concept prototype ignores the accepted visual direction

Bug

## Current behavior

The concept prototype export takes its colors from the layout agent, not from the accepted visual direction. Found by the PL-046 run and review, 2026-12-05.

## Desired behavior

When a direction is accepted, the prototype export uses its tokens; otherwise it stays as now.

## Definition of done

```gherkin
Scenario: Prototype uses the chosen look
  Given a feature has an accepted visual direction
  When the user exports the concept prototype
  Then it uses that direction's colors and type
```
