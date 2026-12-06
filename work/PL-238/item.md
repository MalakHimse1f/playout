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

## Definition of done

```gherkin
Scenario: A screen reader hears the panel state
  Given the Agent activity panel is closed
  When I open it with the keyboard
  Then the control reports expanded
  And after Escape it reports collapsed
```
