# PL-458: Undo stays offered while Make a demo runs, and is gone once the demo lands

Bug
Category: UI/UX
Parent: PL-397
Serves: Better tools
Changes: Concepts/change toast

## Current behavior

Found by the PL-397 run and review (2026-12-06). While Make a demo runs, the "Concept updated · Undo" toast and Ask's Undo button stay offered. Pressing either is refused because a step is running, and once the demo lands that Undo is gone anyway, since a rebuilt demo clears the change before it.

## Desired behavior

While Make a demo runs on a concept, neither the toast nor Ask offers Undo for that concept's change.

## Definition of done

```gherkin
Scenario: No Undo during Make a demo
  Given a change to concept 1 has landed and Undo is offered
  When the owner presses Make a demo on concept 1
  Then the toast and Ask no longer offer Undo for that change
```
