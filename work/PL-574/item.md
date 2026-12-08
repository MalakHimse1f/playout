# PL-574: Connect MCP servers a person adds to autopilot, running only commands the owner configured

Enhancement
Category: New features
Parent: PL-200
Serves: Better tools
Changes: flow concept autopilot tools

## Desired behavior

Found by the PL-200 run and review of PR #4 (2026-12-08). A custom MCP server added to the autopilot tools is only named in the prompt. Playout connects it to the run, but starts a local server only from a command the owner trusted on this computer, never one that came with the project.

```gherkin
Scenario: Trusted custom server
  Given the owner added an MCP server and trusted its command
  When autopilot runs with Claude Code
  Then the run's agent has that server available
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Trusted command connected
  Given a custom MCP server whose command the owner trusted on this computer
  When autopilot runs with Claude Code
  Then the run's agent has that server available

Scenario: Untrusted command not run
  Given a custom MCP server that came with a cloned project and was not trusted here
  When autopilot runs
  Then Playout does not start its command
  And the run says the server was not connected because its command is not trusted
```
