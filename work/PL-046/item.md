# PL-046: Guide visual direction for new and early apps

Enhancement

## Desired behavior

```gherkin
Scenario: Start with a new or early app
  Given a person starts a new app without an attached repository, or the agent judges an attached app repository too early to provide an established visual direction
  When the person enters the visual direction flow
  Then Playout uses one to three researched design skills to present a small set of visual options and device-appropriate samples

Scenario: Review the options
  Given visual options are available
  When the user reviews them in the guided flow
  Then the user can accept or reject options and see the cross-platform tokens for an accepted direction
```

## Desired user experience and UI

Visual direction is a multi-step review with its own device samples and token preview. Playout puts approved tokens in the build agent’s spec and keeps Layout wireframes plain and unstyled.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): Visual is its own step, placed before Layout (before Spec when Layout is skipped). It shows for concept features and for features whose ground agent judged the app `early` (a new `ground.visual` field); an older ground with no judgment gets no step. Once directions are on the record the step stays, also if a later ground run calls the app established, so an accepted direction can still be seen and cleared; the accepted tokens count in the spec version. A person starts it with one button; it does not run inside the automatic pipeline. The agent returns one to three named approaches, two to four directions, and one token set per direction in points (pt, dp, CSS px) with a font family per target. One direction is accepted at a time; accepting another leaves the first unreviewed. The samples draw a small sample screen from the brief in each target's device frame, not the Layout screens. The concept decisions prompt no longer asks for a visual direction decision.

## Definition of done

```gherkin
Scenario: Approve a direction
  Given the user has reviewed device-appropriate samples and accepts a direction
  When the spec is prepared for the build agent
  Then the spec carries the approved typography, including font and weight, spacing, radius, color and shadow tokens for the target platforms

Scenario: Review direction without styling Layout
  Given the user has accepted one option and rejected another
  When the user opens its samples and then opens Layout
  Then samples stay in the visual direction flow and Layout shows plain wireframes without the preferred styling
```
