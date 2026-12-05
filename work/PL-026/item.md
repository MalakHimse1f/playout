# PL-026: Compare alternative arrangements in Layout

Enhancement

## Desired behavior

```gherkin
Scenario: Compare screen arrangements
  Given a screen has a current drawing
  When the user asks for a few arrangements
  Then they can compare the resulting versions with the current drawing
```

## Desired user experience and UI

The current drawing and alternatives are labeled. The versions stay in Layout so the user can compare the same screen and pose.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a selected frame's pane has "Other arrangements" with "Ask for alternatives". One agent run draws 2 or 3 whole versions of that screen and keeps them beside the drawing, which never changes; asking again replaces them, and Clear drops them. "Compare versions" opens a dialog in Layout with the current drawing, Alternative A, B (and C), all in the pose selected on the canvas. Making an alternative the drawing is left out: comment on the screen and send it to the agent for that.

## Definition of done

```gherkin
Scenario: See alternatives
  Given multiple arrangements were returned for a screen
  When the user reviews them
  Then each one is distinguishable and shows the same screen and pose for comparison
```
