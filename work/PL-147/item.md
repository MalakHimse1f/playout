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

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): one shared module, `src/core/legible.js`, loaded by Node and the browser alike, holds `readableOn` (black or white, whichever measures more WCAG contrast on the fill, white on a tie) and the font-family list helpers. The sample, the prototype (with or without an accepted direction) and the visual check all call it; the sample's `onColor` and the prototype's own luminance switch are gone.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): text on a fill is pure black `#000000` or pure white `#ffffff` in both the sample and the prototype. The sample's softer `#111111` is dropped so the two match exactly. The prototype without an accepted direction now writes `#ffffff` where it wrote `#fff`: the same color.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): the status bar and home indicator (time, battery, ring, home bar) are drawn in a new device kit variable `--dv-status`, black when unset. The sample and the prototype set it to `readableOn(background)`, the direction's background token, so a dark direction gets a light status bar in both. The device's hardware (camera, island) stays black. The Concepts canvas keeps its own `.dark` rule.

Decided 2026-12-06 by the PL-147 review for Lane (Lane may change it): where the status bar sits on the desk behind an iPad app in a window, not on the app, it keeps the kit's black, which reads on the desk.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): a font family is one name or a CSS list (`"Inter", sans-serif`). The check refuses an empty family, an empty name between commas, unmatched quotes, and names holding anything but letters and digits in any script, spaces, dots, hyphens and underscores. Drawing quotes each name, leaves generic families and `-apple-system` bare, and adds `system-ui,sans-serif` only when the list has no generic family. A family stored before this check is still drawn safely: characters it may not hold are dropped. A fallback is not required, since one is added.

## Definition of done

```gherkin
Scenario: Mid-tone accent
  Given an accepted direction with accent #ff5a36
  When the user views the Visual sample and the exported prototype
  Then both show the same readable text color on the accent
```
