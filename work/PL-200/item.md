# PL-200: Custom autopilot MCP servers and keyed tools are only suggested to the agent, never connected

Bug
Category: Serious bugs
Parent: PL-183
Serves: Better tools
Changes: flow concept autopilot tools

## Current behavior

Since PL-183, a custom MCP server or a tool that needs a key (Brave, Tavily, Firecrawl, Figma MCP) is only named in the autopilot prompt: the agent is told to use it if it is already set up where it runs, otherwise to skip it. Playout does not add it to the provider's own configuration, keeps no keys, shows no last test result per tool, and a git URL skill is not pinned to a commit or shown with its license and scripts before it is turned on. Found by the PL-183 run and review, 2026-12-05.

## Desired behavior

Playout connects a turned-on MCP server or keyed tool into the chosen provider's configuration for the autopilot run only, with keys in the OS keychain, shows each tool's last result (worked, empty, blocked, unavailable), and pins a git skill to a commit showing its license and scripts before it is turned on.

## Definition of done

```gherkin
Scenario: Keyed tool connected for the run
  Given Tavily is turned on with a key saved in the keychain
  When autopilot runs with Claude Code
  Then the run's agent has Tavily available
  And the key is not written to any project file
```
