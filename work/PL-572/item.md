# PL-572: Connect keyed tools to Codex research runs

Enhancement
Category: New features
Parent: PL-200
Serves: Better tools
Changes: flow concept autopilot tools

## Desired behavior

Found by the PL-200 run and review of PR #4 (2026-12-08). Keyed tools are connected only when research runs with Claude Code; a Codex research run still gets the prompt note. Codex runs get the same tools for the run only, with keys from the OS credential store.

```gherkin
Scenario: Tavily with Codex
  Given a key saved as "Playout Tavily"
  When autopilot researches with Codex
  Then the run's agent has Tavily available
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Keyed tool connected for a Codex run
  Given the search tool is on and a key is saved as "Playout Tavily"
  When autopilot researches with Codex
  Then the run's agent has Tavily available
  And the key is not written to any project file or to Codex's own settings
```
