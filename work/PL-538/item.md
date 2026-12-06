# PL-538: At 1440 px the step tabs fold into the picker once a feature shows the slice estimate, even with Agent activity idle

Bug
Category: UI/UX
Parent: PL-371
Serves: Better tools
Changes: All screens/step tabs

## Current behavior

Found by the browser check of Agent activity with real agents (2026-12-06). At 1440 px, once a feature shows the slice estimate in the top bar, the step tabs fold into the picker even with Agent activity idle: the middle column gets 526 px of the 549 px the tabs need. This is close to PL-500, which is the same fold at 1280 px with nothing running.

## Desired behavior

At 1440 px the step tabs stay as tabs while the top bar shows the slice estimate and Agent activity is idle.

## Definition of done

```gherkin
Scenario: The step tabs stay tabs at 1440 px with the slice estimate shown
  Given the window is 1440 px wide
  And the open feature shows its slice estimate in the top bar
  And no agent is running
  When the person looks at the top bar
  Then the step tabs show as tabs, not folded into the picker
```
