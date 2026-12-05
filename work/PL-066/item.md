# PL-066: Research stays grounded in a kit after facts narrows the targets

Bug

## Current behavior

Found by the PL-007 review, 2026-12-04. Ground runs before Facts, and nothing tracks whether Ground is still current. When a feature's targets change after Ground (by a facts answer or by hand) so that the project's kit starts or stops building for them, Ground is not redone, so a feature narrowed from iPhone and web to web only keeps crediting SwiftUI in its footing and layout.

## Desired behavior

When a feature's targets change after Ground so that the project's kit starts or stops building for them, Playout shows Ground as out of date and the next run redoes it.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): "the next run" is any run of a stage after Ground (a single stage such as Draw the decisions, or a range): it runs Ground again first, once the run is not waiting for people. Ground stored before this change for a built-in kit did not record the kit's platform and counts as current until it runs again. Only the project's component kit counts as a kit here.

## Definition of done

```gherkin
Scenario: Narrowed targets make Ground out of date
  Given a feature grounded for iPhone and web with a SwiftUI kit
  When a facts answer narrows its targets to web only
  Then Ground shows as out of date
  And the next run redoes Ground without SwiftUI in its footing

Scenario: Unrelated target changes keep Ground current
  Given a grounded feature
  When its targets change in a way that does not change which kits build for it
  Then Ground stays current
```
