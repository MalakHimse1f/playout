# PL-545: An item's Needs decision line still reads as open after its decision file is answered

Bug
Category: Minor bugs
Parent: PL-222
Serves: Better tools
Changes: flow backlog write

## Current behavior

Found by the PL-222 run and review (2026-12-06). Once a written item's decisions/D-NN.md is answered, the item's "Needs decision: ..." line still reads as open, because nothing rewrites it.

## Desired behavior

After the decision file is answered, the item's line records the answer instead of reading as an open question.

## Definition of done

```gherkin
Scenario: An answered decision no longer reads as open
  Given a written item with "Needs decision" and an open decisions/D-01.md
  When the owner answers D-01.md
  Then the item no longer reads "Needs decision" for that question
  And it records the answer
```
