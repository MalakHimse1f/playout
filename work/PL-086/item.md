# PL-086: Outside agents' orders miss the accepted visual direction

Bug

## Current behavior

Order files written for outside agents (renderOrder, non-agent path) include project rules but not the accepted visual direction's tokens, so an outside build ignores the chosen look. Found by the PL-046 run and review, 2026-12-05.

## Desired behavior

Order files for outside agents carry the same accepted tokens the built-in build prompt gets.

## Definition of done

```gherkin
Scenario: Outside build gets the chosen look
  Given a feature has an accepted visual direction
  When an order file is written for an outside agent
  Then it lists the accepted direction's tokens
```
