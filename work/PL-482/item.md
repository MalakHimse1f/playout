# PL-482: After the refusal for a swap marker Playout did not write, the owner is not told how to clear it

Bug
Category: UI/UX
Parent: PL-407
Serves: Better tools
Changes: Concepts canvas/concept actions

## Current behavior

Found by the PL-407 run and review (2026-12-06). When a concept's .next/swap.json is in a form Playout does not write, a change, Undo and Make a demo are refused for that concept, and they stay refused. The message says the files were left as they are but not what the owner can do to clear them.

## Desired behavior

The refusal tells the owner how to clear the leftover files so change, Undo and Make a demo work again for that concept.

## Definition of done

```gherkin
Scenario: Refusal says how to clear the leftover marker
  Given concept 1 has a .next/swap.json Playout did not write
  When the owner asks for a change to concept 1
  Then the refusal says how to clear the leftover files
  And after the owner follows it, a change to concept 1 runs
```
