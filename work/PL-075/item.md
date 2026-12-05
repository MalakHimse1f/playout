# PL-075: Phone detail sheet footer covers its last section

Bug

## Current behavior

On a phone, the Backlog detail sheet's sticky footer covers the sheet's last section until the user scrolls all the way down. Found by the PL-017 runner, 2026-12-04.

## Desired behavior

The last section of the sheet can be read in full above the footer.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): at the end of the sheet the footer already sits below the last section; the real fault was that on a phone the footer stacked every button on its own row and took about 208px of a 318px sheet, so a work order's last section (Work order file, 134px) could not fit above it. The fix lets two wide footer buttons share a row on a phone (Build and Copy, Build and Review), which brings the footer to about 166px. The sheet keeps its 40% height. A last section taller than the room left (a very short phone or a long section) can still clip at the end; a taller Backlog sheet on phones is the next step if that shows up.

## Definition of done

```gherkin
Scenario: Reading the end of the sheet
  Given a Backlog detail sheet is open at phone width
  When the user scrolls to the end of the sheet
  Then the last section is fully visible above the sticky footer
```
