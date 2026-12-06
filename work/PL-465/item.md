# PL-465: A change's check problems number screens in the whole concept's order, so the repair can name the wrong screen

Bug
Category: Moderate bugs
Parent: PL-210
Serves: Better tools
Changes: flow concept checks

## Current behavior

Found by the PL-210 run and review (2026-12-06). A change's reply holds only the screens it changed, but the problems its check finds point at screens[i] by the screen's place in the whole concept. The repair prompt then says screens[2] when the reply has one screen, or names another changed screen than the one at fault.

## Desired behavior

A change's check problems point at the screen by its place in the reply, or by its name, so the repair prompt names the screen the agent sent.

## Definition of done

```gherkin
Scenario: Repair names the changed screen
  Given a concept with screens home, ledger and settings
  And a change whose reply holds only settings, which sets the page size
  When Playout checks the reply
  Then the repair prompt points at screens[0] or names settings
```
