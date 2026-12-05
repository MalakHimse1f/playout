# PL-075: Phone detail sheet footer covers its last section

Bug

## Current behavior

On a phone, the Backlog detail sheet's sticky footer covers the sheet's last section until the user scrolls all the way down. Found by the PL-017 runner, 2026-12-04.

## Desired behavior

The last section of the sheet can be read in full above the footer.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): at the end of the sheet the footer already sits below the last section; the fault is room. On a phone the footer stacked every button on its own row (about 208px of a 318px sheet), so a work order's last section (Work order file, about 135px) could not fit above it. Two wide footer buttons now share a row on a phone (Build and Copy, Build and Review), which brings the footer to about 166px.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): while a work order or a scenario is open in the Backlog, the phone sheet is 55% of the screen instead of 40%, so the Work order file section fits above the footer at 375x667 too. Only the Backlog's open detail sheet grows (its footer is marked `bl-detail`); the 40% rule every other step uses stays as it is, and the Backlog summary keeps 40%.

## Definition of done

```gherkin
Scenario: Reading the end of the sheet
  Given a Backlog detail sheet is open at phone width
  When the user scrolls to the end of the sheet
  Then the last section is fully visible above the sticky footer, if it fits the sheet
  And a taller last section shows its end above the footer and the rest is readable by scrolling
```

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the scenario was changed to what can hold. No sheet shorter than its last section can show all of it at once, so a taller last section only has to end above the footer.
