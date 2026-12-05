# PL-080: New layout-check problems are matched by message text only

Bug

## Current behavior

When a redraw or a PL-026 alternative arrangement is checked for new layout-check problems, problems are matched by message text alone (`src/server/layout-requests.js` ~196, ~205). Generic messages such as "at most three notes" or "a wide state has two or three panes" then match problems already present on other screens, so a new problem on this screen is hidden. The match also ignores device and pose. Found by the PL-026 review, 2026-12-05.

## Desired behavior

A problem counts as new unless the same problem, at the same path on the same screen, device and pose, already existed before the change.

## Definition of done

```gherkin
Scenario: Same message elsewhere
  Given another screen already has a "at most three notes" problem
  When a redraw or alternative adds that problem to this screen
  Then the change is sent back as adding a new layout-check problem
```
