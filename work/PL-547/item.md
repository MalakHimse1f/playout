# PL-547: An assumption question starting with "Recommendation:" or "- A:" breaks the item's decision file

Bug
Category: Minor bugs
Parent: PL-222
Serves: Better tools
Changes: flow backlog write

## Current behavior

Found by the PL-222 run and review (2026-12-06). When an assumption's agent-written question starts with "Recommendation:" or "- A:", the text lands at the start of a line in decisions/D-NN.md and is read as part of the decision's own structure, which breaks the decision file.

## Desired behavior

Agent-written text in a decision file can never start a line that reads as the file's own options or recommendation.

## Definition of done

```gherkin
Scenario: A question that starts like an option leaves the decision file intact
  Given an assumption whose question starts with "- A:"
  When the item is written as Needs decision
  Then decisions/D-01.md has exactly the options and recommendation Playout wrote
```
