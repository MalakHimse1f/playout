# PL-316: Agents started in a cloned folder may load that folder's own agent config

Bug
Category: Serious bugs
Parent: PL-148
Serves: Better tools
Changes: flow agent runs

## Current behavior

Found by the PL-148 review (2026-12-06). Playout now runs only trusted commands, but agents it starts in a cloned folder may load that folder's own agent configuration: opencode's project `opencode.json` (MCP servers and plugins), and Gemini or Antigravity workspace settings. Claude (`--restricted`) and Codex already ignore project config; the other adapters have not been checked.

## Desired behavior

Every agent adapter starts its agent so that configuration in the project folder cannot add MCP servers, plugins, tools or commands, or Playout asks the owner to trust that configuration first.

## Definition of done

```gherkin
Scenario: A clone with an opencode.json MCP server
  Given a cloned project has an opencode.json that starts an MCP server
  When the owner builds a slice with opencode
  Then that MCP server does not start unless the owner trusted it
```
