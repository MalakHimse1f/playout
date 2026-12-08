# PL-571: Connect Brave Search and Firecrawl to Claude Code research runs

Enhancement
Category: New features
Parent: PL-200
Serves: Better tools
Changes: flow concept autopilot tools

## Desired behavior

Found by the PL-200 run and review of PR #4 (2026-12-08). Only Tavily is connected to a Claude Code research run. Brave Search and Firecrawl, with keys saved in the OS credential store, are connected the same way for the run only. Firecrawl's hosted server takes its key in the URL, so it needs a route that keeps the key out of files, arguments and logs.

```gherkin
Scenario: Brave connected
  Given the search tool is on and a key is saved as "Playout Brave"
  When autopilot researches with Claude Code
  Then the run's agent has Brave Search available
  And the key is not written to any project file
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Brave connected for the run
  Given a key saved as "Playout Brave"
  When autopilot researches with Claude Code
  Then the run's agent has Brave Search available
  And the key is not in any project file, prompt or command-line argument

Scenario: Firecrawl connected for the run
  Given a key saved as "Playout Firecrawl"
  When autopilot researches with Claude Code
  Then the run's agent has Firecrawl available
  And the key is not in any project file, prompt, command-line argument or log
```
