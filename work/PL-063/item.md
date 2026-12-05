# PL-063: A settled question still offers Undo in the outside agent section

Bug

## Current behavior

Found by the PL-003 runner, 2026-12-04, while testing settled questions on a Backlog work order. After a question on a work order is settled, the order pane's "From an outside agent" section still offers Undo on that question.

## Desired behavior

Undo in the "From an outside agent" section is available only while the question is open. Once it is settled, that section no longer offers Undo on it.

## Definition of done

```gherkin
Scenario: No Undo on a settled question
  Given a work order question from an outside agent has been settled
  When the person opens the order pane
  Then the "From an outside agent" section offers no Undo on that question

Scenario: Undo while the question is open
  Given a work order question from an outside agent is still open
  When the person opens the order pane
  Then Undo is offered on that question
```
