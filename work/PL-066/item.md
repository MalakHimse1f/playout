# PL-066: Research stays grounded in a kit after facts narrows the targets

Bug

## Source

PL-007 review, 2026-12-04. Ground runs before Facts, and nothing tracks whether Ground is still current.

## Desired behavior

When a feature's targets change after Ground (by a facts answer or by hand) so that the project's kit starts or stops building for them, Playout shows Ground as out of date and the next run redoes it. A feature narrowed from iPhone and web to web only then stops crediting SwiftUI in its footing and layout.
