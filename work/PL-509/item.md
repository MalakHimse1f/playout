# PL-509: While research runs, its Agent activity line shows the start-up note instead of what the agent is doing

Bug
Category: Minor bugs
Parent: PL-236
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-236 run and review (2026-12-06). While research runs, the live line under its row in Agent activity shows the start-up note (research runs from memory and what it finds is "assumed"...) instead of what the agent is doing at the moment.

## Desired behavior

While research runs, its live line in Agent activity shows what the agent is doing, as it does for the other stages. The start-up note stays out of the live line.

## Definition of done

```gherkin
Scenario: The research row shows what the agent is doing
  Given research runs for a feature
  And the agent has started reading sources
  When the person opens Agent activity
  Then the research row's live line says what the agent is doing
  And it does not show the start-up note about running from memory
```
