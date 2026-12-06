# PL-489: On a phone the Agent activity sheet's focus ring is square over its rounded corners

Bug
Category: Minor bugs
Parent: PL-238
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-238 run and review (2026-12-06). On a phone, the keyboard focus ring on the Agent activity sheet is a square box drawn over the sheet's rounded top corners.

## Desired behavior

The focus ring on the phone sheet follows the sheet's rounded top corners.

## Definition of done

```gherkin
Scenario: Sheet focus ring follows its corners
  Given the screen is 360 px wide
  When the person opens the Agent activity sheet from the keyboard
  Then the focus ring follows the sheet's rounded top corners
```
