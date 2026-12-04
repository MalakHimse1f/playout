# PL-003: Settled product answers are missing from builder handoffs

Bug

## Current behavior

Settling a product question releases the order, but the answer stays in the discussion and is absent from the exported order and the builder’s handoff.

## Desired behavior

Give the builder the settled answer when it picks up the affected order.

## Definition of done

```gherkin
Scenario: Resume with the answer
  Given product has settled a question on one work order
  When Playout exports the order and a builder picks it up
  Then the export and builder handoff both carry the settled answer on that order only
```
