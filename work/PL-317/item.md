# PL-317: Autopilot custom tools from a cloned playout.json reach agent prompts without asking

Bug
Category: Moderate bugs
Parent: PL-148
Serves: Better tools
Changes: flow autopilot tools

## Current behavior

Found by the PL-148 review (2026-12-06). Custom autopilot tools set in a cloned `playout.json` ("Read the skill at <source>…", MCP start commands) are put into agent prompts without the owner trusting them.

## Desired behavior

Custom tools from the project file reach an agent only after the owner trusts them, as commands do.

## Definition of done

```gherkin
Scenario: A clone with a custom autopilot tool
  Given a cloned playout.json lists a custom autopilot tool
  When the owner starts the autopilot
  Then Playout shows the tool and uses it only after the owner trusts it
```
