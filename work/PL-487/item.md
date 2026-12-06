# PL-487: Agent activity opened from a replaced top bar loses focus on Escape and closes on resize

Bug
Category: Moderate bugs
Parent: PL-238
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-238 run and review (2026-12-06). When the Agent activity panel was opened from a top bar that has since been replaced, Escape sends focus back to the removed control, so focus lands on the page body. The leftover panel also closes when the window resizes, because popover() cannot follow a control that is gone.

## Desired behavior

After the top bar is replaced, the open panel follows the new Agent activity control: Escape returns focus to that control, and resizing the window keeps the panel open beside it.

## Definition of done

```gherkin
Scenario: Panel follows the new top bar
  Given the Agent activity panel is open
  And the top bar has been replaced
  When the person presses Escape
  Then focus is on the new Agent activity control
```
