# PL-486: Other controls that open a popover never say whether it is open

Bug
Category: UI/UX
Parent: PL-238
Serves: Better tools
Changes: All screens/popover controls

## Current behavior

Found by the PL-238 run and review (2026-12-06). Share, the Layout device, page and view pickers, the Spec step's dialog button, the backlog "Choose a view" button and the More menu have aria-haspopup but no aria-expanded, so a screen reader cannot tell whether their popover is open. Since PL-238, popover() takes an onClose hook that runs however the popover closes, so each control can follow its popover the way the Agent activity control does.

## Desired behavior

Each of these controls reports aria-expanded true while its popover is open and false once it closes, whether it closes by the control, Escape, a click outside or another popover opening.

## Definition of done

```gherkin
Scenario: Share reports its popover state
  Given the Share control is shown
  When the person opens Share
  Then the Share control reports aria-expanded true
  When the person presses Escape
  Then the Share control reports aria-expanded false
```
