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
