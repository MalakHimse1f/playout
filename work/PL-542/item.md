# PL-542: The work orders cover only half of a slice's decided scenarios

Bug
Category: Moderate bugs
Parent: PL-222
Serves: Better tools
Changes: flow plan stage

## Current behavior

Found by the PL-222 run and review (2026-12-06). In the real run, the work orders were written for only 5 of the slice's 10 decided scenarios, so half of the slice's scenarios had no order to build them. (Their agent-time estimates, about 42 min per order against Scope's 37 for the whole slice, are PL-533.)

## Desired behavior

Every decided scenario of a slice is covered by at least one work order, or the stage says which scenarios have none and does not finish as if the slice were covered.

## Definition of done

```gherkin
Scenario: Every decided scenario has a work order
  Given a slice with 10 decided scenarios
  When the work orders for the slice are written
  Then each of the 10 scenarios is covered by at least one work order
```
