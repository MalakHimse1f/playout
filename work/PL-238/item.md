# PL-238: The Agent activity control never says whether its panel is open

Bug
Category: UI/UX
Parent: PL-229
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-229 review (2026-12-05). The Agent activity control has aria-haspopup but no aria-expanded, so a screen reader cannot tell whether the panel is open.

## Desired behavior

The control carries aria-expanded="true" while its panel or phone sheet is open and "false" when it is closed.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the state belongs to the panel, not to the control that opened it, so the control reports expanded however the panel opened (the control, the keyboard, or a link elsewhere calling openActivity) and collapsed however it closed (the control again, Escape, a click outside, another popover, Open on a row). A new page's bar that comes in while the panel is still open reports it open too; the panel is not closed by a route change.
Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): while open the control also carries aria-controls naming the panel, and drops it when closed, as the app's picker does (controls.js). Selecting the control while the panel is open always closes it, even when a link elsewhere opened it.

## Definition of done

```gherkin
Scenario: A screen reader hears the panel state
  Given the Agent activity panel is closed
  When I open it with the keyboard
  Then the control reports expanded
  And after Escape it reports collapsed
```
