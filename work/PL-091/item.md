# PL-091: Concept prototype ignores the accepted visual direction

Bug

## Current behavior

The concept prototype export takes its colors from the layout agent, not from the accepted visual direction. Found by the PL-046 run and review, 2026-12-05.

## Desired behavior

When a direction is accepted, the prototype export uses its tokens; otherwise it stays as now.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the prototype takes the direction's four colors and its title and body type (family per target, size, weight, line). The screen is `background`, cards, fields and other parts the wireframes paint white are `surface`, primary actions are `accent`, and the wireframe grays are `text` mixed into `background`, so a dark direction reads. Spacing, radius and shadow stay the wireframes' own, because the wireframes size their parts in fixed points.

## Definition of done

```gherkin
Scenario: Prototype uses the chosen look
  Given a feature has an accepted visual direction
  When the user exports the concept prototype
  Then it uses that direction's colors and type
```
