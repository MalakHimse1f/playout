# PL-377: There is no way back to devices that follow the Platforms answer

Bug
Category: Moderate bugs
Parent: PL-171
Serves: Better tools
Changes: Decide/Platforms fact card

## Current behavior

Found by the PL-171 run and review (2026-12-06). Once a feature has devices of its own, changing the Platforms answer changes nothing but the note, and there is no one-step way to make the devices follow the answer again. Undoing the first device switch on a feature that followed the answer saves those devices as the feature's own, so after an Undo the answer no longer changes them.

## Desired behavior

Undo of the first switch returns the feature to following the answer, and the card offers a way to follow the answer again.

## Definition of done

```gherkin
Scenario: Undo the first switch
  Given a feature's devices follow the Platforms answer
  When I switch a device off and press Undo
  Then the feature follows the answer again and has no devices of its own
```
