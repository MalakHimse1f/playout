# PL-087: Proposing new directions drops the accepted one without asking

Bug

## Current behavior

On the Visual step, "Propose new directions" wipes an accepted direction straight away, with no confirmation. Found by the PL-046 run and review, 2026-12-05.

## Desired behavior

When a direction is accepted, proposing new ones first asks the user to confirm that the accepted direction will be cleared.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the confirmation lives only in the web app, as the app's usual dialog with "Keep it" and "Propose new directions". The server is unchanged: the Visual step is the only caller of the propose endpoint, and the accepted direction is only cleared when the new set lands, so a failed run keeps it.

## Definition of done

```gherkin
Scenario: Confirm before replacing an accepted direction
  Given a feature has an accepted visual direction
  When the user chooses Propose new directions
  Then Playout asks to confirm before clearing it
  And cancelling keeps the accepted direction
```
