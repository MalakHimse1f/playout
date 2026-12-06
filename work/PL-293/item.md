# PL-293: The Concepts canvas keeps its own dark-background check, so the home indicator stays black on dark concepts

Bug
Category: Minor bugs
Parent: PL-147
Serves: Better tools
Changes: Concepts/device frames

## Current behavior

Found by the PL-147 run (2026-12-05). Since PL-147 the Visual sample and the prototype pick status-bar and on-fill colors with `src/core/legible.js` and `--dv-status`, but the Concepts canvas still uses its own `darkBackground` check (below 0.18 luminance) and `.cx-device.dark` CSS. The home indicator stays black on dark concepts.

## Desired behavior

The Concepts canvas uses the same shared contrast pick and status-bar variable as the sample and the prototype.

## Definition of done

```gherkin
Scenario: A dark concept
  Given a concept whose direction has a dark background
  When I view it on the Concepts canvas
  Then the status bar and home indicator are light
```
