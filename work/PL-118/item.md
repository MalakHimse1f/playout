# PL-118: Other-platform wording still reaches web-only features

Bug

## Current behavior

After PL-065: interview stack lines such as UI framework and Platforms carry no platform, so an answer like SwiftUI reaches a web-only footing; interview defaults say Defaults from SwiftUI, iOS 27; the ground prompt's project block shows the project kit id (atlas-r1) to a web-only feature's agent; plan and build prompts still use resolveKit (prompt.js:435, :470); kitPlatforms keys on kit name, so two kits with one name collide, and it rereads every kit and the decision log on each profileForFeature call. Found by the PL-065 run and review, 2026-12-05.

## Desired behavior

A web-only feature's prompts, footing and defaults never name another platform's framework or kit; kit lookups use the kit id and are computed once per stage run.

## Definition of done

```gherkin
Scenario: Web-only agent sees no SwiftUI
  Given a SwiftUI project with an interview profile and an approved iOS kit
  When a web-only feature runs Ground, Plan and Build
  Then no prompt or footing names SwiftUI or the iOS kit
```
