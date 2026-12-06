# PL-278: Profile correction box: Cancel drops focus and an old error comes back

Bug
Category: Minor bugs
Parent: PL-130
Serves: Better tools
Changes: Settings/Profile corrections

## Current behavior

Found by the PL-130 run and review (2026-12-05). Cancel in a profile correction box drops keyboard focus to the page, because nothing returns it to the "Suggest …" link that opened it. An "Enter the change and give a reason." error stays on a typed draft and shows again after the form is hidden and reopened.

## Desired behavior

Cancel returns focus to the link that opened the box, and an error shows only for the attempt that caused it.

## Definition of done

```gherkin
Scenario: Cancel from the keyboard
  Given the owner opened a correction box with the keyboard
  When they choose Cancel
  Then focus is on the Suggest link again

Scenario: Reopen after an error
  Given a send was refused with Enter the change and give a reason
  When the owner hides the box and opens it again
  Then no error shows until they send again
```
