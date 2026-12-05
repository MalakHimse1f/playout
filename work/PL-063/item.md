# PL-063: A settled question still offers Undo in the outside agent section

Bug

## Current behavior

Found by the PL-003 runner, 2026-12-04, while testing settled questions on a Backlog work order. After a question on a work order is settled, the order pane's "From an outside agent" section still offers Undo on that question.

## Desired behavior

Undo in the "From an outside agent" section is available only while the question is open. Once it is settled, that section no longer offers Undo on it.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the section and the server use one rule (`cannotUndo` in `src/core/updates.js`). An outside question can be undone only while the question it opened is still open, so the server also refuses it when the work order has a newer open question. The settled update stays listed, without Undo; it keeps its current look rather than being greyed out like an undone one.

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
