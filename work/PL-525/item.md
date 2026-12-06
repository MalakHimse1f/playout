# PL-525: At 1440 px the Agent activity chip cuts a finished run's name so it no longer says what ran or that it is done

Bug
Category: UI/UX
Parent: PL-373
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-373 run and review (2026-12-06). At 1440 px the top bar's Agent activity chip cuts a finished run's name to "Ground to... 0s" (the whole-word cut since PL-371), so it no longer says which run it was or that it is done.

## Desired behavior

At 1440 px the chip says what ran and that it is done, as in "Ground to Facts done".

## Definition of done

```gherkin
Scenario: The chip names a finished run at 1440 px
  Given the window is 1440 px wide
  And a Ground to Facts run has just finished
  When the person looks at the top bar's Agent activity chip
  Then the chip says "Ground to Facts done"
```
