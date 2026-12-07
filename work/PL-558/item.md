# PL-558: An open strip hint catches the first Escape even when focus is elsewhere

Bug
Category: Minor bugs
Parent: PL-550
Serves: Better tools
Changes: Backlog/plan strip

## Current behavior

Found by the PL-550 run and review (2026-12-07). While a schedule strip hint is open, the first Escape closes the hint even when focus is somewhere else, such as a comment box, so that Escape does not do what the focused control expects.

## Desired behavior

Escape closes a strip hint only when focus is on the hint's mark or the pointer opened it over the strip; with focus elsewhere, Escape goes to the focused control.

## Definition of done

```gherkin
Scenario: Escape in a comment box is not caught by the hint
  Given a strip hint is open
  And focus is in a comment box
  When I press Escape
  Then the comment box handles the Escape
```
