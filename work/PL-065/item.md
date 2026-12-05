# PL-065: Web features can still see platform names from profiles and team kits

Bug

## Source

PL-007 runner, 2026-12-04. PL-007 stopped the built-in SwiftUI kit from reaching web-only features; three smaller paths remain.

## Desired behavior

A feature that ships only to the web is never shown components or wording from another platform:

- Profile components made through the interview (platform "unknown") that carry SwiftUI names are not offered to a web-only feature.
- A footing written from a profile does not credit the web feature's components to the project's other stack.
- A team-approved kit for another platform is not named as the web feature's pinned kit in its export.
