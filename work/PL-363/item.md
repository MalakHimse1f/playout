# PL-363: While a scenario plays, the first key press on any Decide button only skips the playback

Bug
Category: UI/UX
Parent: PL-168
Serves: Better tools
Changes: Decide/scenario playback

## Current behavior

Found by the PL-168 run and review (2026-12-06). While a scenario is playing on Decide, the first Enter or Space on any Decide button only skips the playback instead of pressing the button. This predates PL-168.

## Desired behavior

A key press on a Decide button presses it (stopping the playback), and only keys on the playback itself skip it.

## Definition of done

```gherkin
Scenario: Press a choice during playback
  Given a scenario is playing on Decide
  When I press Enter on an option
  Then the option is chosen
```
