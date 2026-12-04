# PL-007: Web-only features can claim SwiftUI components by default

Bug

## Current behavior

A web-only feature can say its components are assumed from SwiftUI if the project defaults to a SwiftUI kit.

## Desired behavior

Describe components using the feature’s targets and their available evidence.

## Definition of done

```gherkin
Scenario: Web feature in a SwiftUI project
  Given the project defaults to SwiftUI and the feature ships only to the web
  When the feature is researched, laid out and exported
  Then its component footing describes web evidence or assumptions without attributing them to SwiftUI
```
