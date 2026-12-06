# PL-308: Builder lanes look alike when two builders use the same model

Bug
Category: UI/UX
Parent: PL-034
Serves: Better tools
Changes: Backlog/builder lanes

## Current behavior

Found by the PL-034 run and review (2026-12-06). A builder lane shows only the model, and names the builder's use line only in a tooltip, so two builders on the same model look identical at a glance.

## Desired behavior

Each lane shows the builder's own name or use line next to the model and its order.

## Definition of done

```gherkin
Scenario: Two Haiku builders
  Given two builders both run on Haiku
  When a parallel build is running
  Then each lane shows its builder's use line without hovering
```
