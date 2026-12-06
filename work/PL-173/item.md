# PL-173: Some iOS wording still reaches web-only features

Bug
Category: Moderate bugs
Parent: PL-118
Serves: Better tools
Changes: flow stage prompts

## Current behavior

Since PL-118 a web-only feature's prompts drop the SwiftUI stack lines and the iOS kit, but: the Ground stage guide (`stages/ground.md`) shows its SwiftUI example to every Ground agent; an interview's design system answer (e.g. "Apple HIG") carries no platform and still reaches web-only features; the Ground prompt's playout.json lists every project target, including the iPhone target with `min_os: iOS 27`; `kitGround` (`src/server/stage.js` ~542) still saves the iOS kit's id and platform on a web-only feature's record (fits: false). PROJECT.md and team rules naming SwiftUI reach web-only prompts unchanged (Lane's own text). Found by the PL-118 run and review, 2026-12-05.

## Desired behavior

A web-only feature's agents see no iOS-only guide examples, design-system answers, targets or kit metadata.

## Definition of done

```gherkin
Scenario: Web-only Ground sees no iPhone target
  Given a SwiftUI project with a web-only feature
  When Ground runs for that feature
  Then its prompt names no iPhone target, iOS version or Apple HIG
```
