# PL-190: The selected concept screen shows a double ring

Bug
Category: UI/UX
Parent: PL-182
Serves: Better tools
Changes: Concepts canvas/selection ring

## Current behavior

On the concepts canvas (PL-182) the selected device frame shows its own outline plus the selection shadow, two rings at once (`src/web/css/concepts.css`). Found by the PL-182 run, 2026-12-05.

## Desired behavior

One clear selection treatment on the selected screen, as on Layout.

## Definition of done

```gherkin
Scenario: One ring
  Given the concepts canvas with two screens
  When I select the second screen
  Then it shows a single selection ring
```
