# PL-082: A second profile export is refused until the page reloads

Bug

## Current behavior

After a one-click profile export in a single-folder project, Settings doesn't reload the folder's profile state. A second export from the same view is then refused as out of date until the page is reloaded. Found by the PL-030 runner, 2026-12-05.

## Desired behavior

After an export, the profile view shows the folder's new state, so another export works without a reload.

## Definition of done

```gherkin
Scenario: Export twice
  Given a single-folder project has just exported its profile
  When the owner exports again from the same view
  Then the export succeeds without reloading the page
```
