# PL-075: Phone detail sheet footer covers its last section

Bug

## Current behavior

On a phone, the Backlog detail sheet's sticky footer covers the sheet's last section until the user scrolls all the way down. Found by the PL-017 runner, 2026-12-04.

## Desired behavior

The last section of the sheet can be read in full above the footer.

## Definition of done

```gherkin
Scenario: Reading the end of the sheet
  Given a Backlog detail sheet is open at phone width
  When the user scrolls to the end of the sheet
  Then the last section is fully visible above the sticky footer
```
