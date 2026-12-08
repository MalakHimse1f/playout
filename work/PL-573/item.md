# PL-573: Connect the Figma MCP server for the draw step

Enhancement
Category: New features
Parent: PL-200
Serves: Better tools
Changes: flow concept autopilot tools

## Desired behavior

Found by the PL-200 run and review of PR #4 (2026-12-08). The Figma MCP tool is only named in the autopilot prompt. When it is turned on and its key is saved, Playout connects it to the agent that draws the concepts, for that run only.

```gherkin
Scenario: Figma for drawing
  Given Figma MCP is turned on with a key saved
  When autopilot draws concepts with Claude Code
  Then the drawing agent has Figma MCP available
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Figma MCP connected for the draw step
  Given Figma MCP is turned on with a key saved in the OS credential store
  When autopilot draws concepts with Claude Code
  Then the drawing agent has Figma MCP available
  And the key is not written to any project file
```
