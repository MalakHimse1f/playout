# PL-147: Visual sample and prototype disagree on dark and accent text

Bug
Category: Serious bugs
Parent: PL-091
Serves: Better tools
Changes: Visual/device sample

## Current behavior

The prototype's device status bar (the 9:41 time) stays dark ink on a dark direction's background. The Visual step's device sample (`onColor`, `src/web/js/visual/sample.js`) still picks text on the accent by a 0.4 luminance switch, so the sample shows white on #ff5a36 while the prototype (PL-091) shows black. A font family given as a CSS list (e.g. "Inter", sans-serif) is squashed into one font name that doesn't exist (`src/server/prototype.js` ~67, `sample.js`); the validator only checks it isn't empty (`validate.js` ~982). Found by the PL-091 run and review, 2026-12-05.

## Desired behavior

The sample and the prototype pick on-accent and status-bar colors the same way, by measured contrast, and font families are validated and kept as a usable list.

## Definition of done

```gherkin
Scenario: Mid-tone accent
  Given an accepted direction with accent #ff5a36
  When the user views the Visual sample and the exported prototype
  Then both show the same readable text color on the accent
```
