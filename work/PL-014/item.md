# PL-014: Layout controls are hard to reach on a narrow viewport

Bug

## Current behavior

When a device column is wider than the viewport, Pose and Play can be offscreen until the canvas is panned. Selecting a frame can also leave its state picker visible while its page name has scrolled away.

## Desired behavior

Keep the relevant drawing controls within reach and show which page the state picker controls.

## Definition of done

```gherkin
Scenario: Wide drawing on a narrow screen
  Given a device column is wider than the viewport and its drawing is in view
  When the user needs to change the pose or play it
  Then both controls can be reached without panning to the center of the column

Scenario: Frame selected below the heading
  Given a selected frame’s state picker is visible and its page heading scrolled away
  When the user looks at the state picker
  Then the associated page name is visible
```
