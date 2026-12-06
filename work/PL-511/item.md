# PL-511: A run that ran stages and then waited says "Ground to Facts done" in the top bar while Agent activity says it waits

Bug
Category: UI/UX
Parent: PL-236
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-236 run and review (2026-12-06). A run that ran stages and then waited for people says "Ground to Facts done" in the top bar, while the Agent activity panel says it is waiting.

## Desired behavior

The top bar says the run waits for people, as the Agent activity panel does, and does not call it done.

## Definition of done

```gherkin
Scenario: The top bar says a waiting run waits
  Given a run ran Ground to Facts and then waited for people
  When the person reads the top bar
  Then it says the run waits
  And it does not say "done"
```
