# PL-202: Undo for a concept change disappears with its toast

Bug
Category: Serious bugs
Parent: PL-184
Serves: Better tools
Changes: Ask/change log

## Current behavior

After a concept change from Ask (PL-184), Undo lives only in the "Concept updated" toast, which lasts about 10 seconds; twice in the real run it was gone before Undo could be pressed. Undo also goes back one step only, and the Ask log heading reads "Asked about this" over change entries too. Found by the PL-184 run and review, 2026-12-05.

## Desired behavior

Undo stays reachable from the change's entry in Ask until another change lands, and the log heading fits both changes and questions.

## Definition of done

```gherkin
Scenario: Undo after the toast
  Given I changed a concept from Ask and the toast has gone
  When I open Ask on that concept
  Then the change's entry offers Undo
```
