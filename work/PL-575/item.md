# PL-575: A saved Tavily key with a space in it fails the whole research step

Bug
Category: Minor bugs
Parent: PL-200
Serves: Better tools
Changes: flow concept autopilot tools

## Current behavior

Found by the PL-200 run and review of PR #4 (2026-12-08). A key saved as "Playout Tavily" with a space inside it is refused when the run builds its MCP server, so the whole research step fails instead of running without Tavily.

## Desired behavior

A key Playout cannot use is skipped: the research runs without Tavily and the run says the saved key was not usable.

## Definition of done

```gherkin
Scenario: Unusable key
  Given the key saved as "Playout Tavily" has a space inside it
  When autopilot researches with Claude Code
  Then the research finishes without Tavily
  And the run says the saved Tavily key could not be used
```
