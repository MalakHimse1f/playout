# PL-267: Project page step dots and feature rows say nothing to screen readers

Bug
Category: UI/UX
Parent: PL-145
Serves: Better tools
Changes: Project page/feature list

## Current behavior

Found by the PL-145 review (2026-12-05). The step dots on the project page have no text for screen readers, and the cells in the feature rows, which are marked as table rows, have no cell role. Only the visible label is read out.

## Desired behavior

A screen reader hears each feature's step as text (for example "Step 5 of 8, Visual"), and the rows and cells have matching roles.

## Definition of done

```gherkin
Scenario: Screen reader on the project page
  Given a feature at Visual
  When a screen reader reads its row
  Then it hears the feature's name and "Step 5 of 8, Visual"
  And each cell in the row has the cell role
```
