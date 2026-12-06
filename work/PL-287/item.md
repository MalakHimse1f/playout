# PL-287: The Visual step still offers Accept and Reject after hand-off

Bug
Category: UI/UX
Parent: PL-138
Serves: Better tools
Changes: Visual/direction actions

## Current behavior

Found by the PL-138 review (2026-12-05). After a slice is handed off its visual direction is frozen (PL-086), but the Visual step still shows Accept and Reject, which only refuse with a toast.

## Desired behavior

After hand-off the Visual step says the direction is frozen for this slice and shows no Accept or Reject.

## Definition of done

```gherkin
Scenario: Visual step after hand-off
  Given the slice is handed off
  When I open the Visual step
  Then it says the direction is frozen for this slice
  And Accept and Reject are not shown
```
