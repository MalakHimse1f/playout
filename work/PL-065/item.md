# PL-065: Web features can still see platform names from profiles and team kits

Bug

## Current behavior

Found by the PL-007 runner, 2026-12-04. PL-007 stopped the built-in SwiftUI kit from reaching web-only features; three smaller paths remain:

- Profile components made through the interview (platform "unknown") that carry SwiftUI names are offered to a web-only feature.
- A footing written from a profile credits the web feature's components to the project's other stack.
- A team-approved kit for another platform is named as the web feature's pinned kit in its export.

## Desired behavior

A feature that ships only to the web is never shown components or wording from another platform.

## Definition of done

```gherkin
Scenario: Interview components with platform names stay out
  Given a profile component made through the interview with platform unknown and a SwiftUI name
  When a web-only feature is offered components
  Then that component is not offered

Scenario: Footing credits the web stack
  Given a project with a web stack and another stack
  When a footing is written from the profile for a web-only feature
  Then its components are credited to the web stack only

Scenario: No other-platform kit pinned in a web export
  Given a team-approved kit for iOS
  When a web-only feature is exported
  Then the export does not name that kit as pinned
```
