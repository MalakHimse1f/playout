# PL-045: Compare editable Layout skills and tools for device-aware UX

Enhancement
Category: New features
Serves: Better tools
Changes: Layout/guidance controls

## Desired behavior

```gherkin
Scenario: Edit Layout guidance
  Given Layout comes with bundled UX and device-aware guidance
  When a user opens the active guidance controls
  Then they can see every active skill or tool, disable bundled skills, and add their own guidance without a hard-coded bundle

Scenario: Compare bundles blind
  Given several researched UX and layout bundles and one realistically complex feature have been chosen
  When the same brief and inputs are run through Playout up to the point just before Build for each bundle
  Then Playout shows the journeys under Option A, Option B, Option C and any additional neutral labels, without identifying the bundles
```

## Desired user experience and UI

Layout shows the active skills and tools with controls to disable bundled guidance and add your own. The comparison puts each anonymous option in its own tab where practical, with the same journey and device views.

## Definition of done

```gherkin
Scenario: Prepare a fair comparison
  Given Layout guidance is being evaluated
  When candidate UX and device-aware skills and tools are researched
  Then several bundles are chosen and a realistically complex feature is selected with the same brief, inputs and device targets for each run

Scenario: Check equivalent journeys
  Given the anonymous options were produced from the same feature and inputs and stopped before Build
  When Lane reviews each journey on iPhone, every supported iPhone Duo layout and orientation, and Mac
  Then each option has comparable evidence on consistency, usability and fit in every pose, with styling outside the judgement

Scenario: Choose guidance to ship
  Given Lane has completed the blind UX judgement
  When the option-to-bundle mapping is revealed
  Then Lane’s winning bundle is identified as the one to ship as editable defaults
```
