# PL-568: The research prompt says Tavily is connected even when its server rejects the key or cannot be reached

Bug
Category: Moderate bugs
Parent: PL-200
Serves: Better tools
Changes: flow concept autopilot tools

## Current behavior

Found by the PL-200 run and review of PR #4 (2026-12-08). Once a "Playout Tavily" key is found, the research prompt says Tavily "is connected for this run". If the key is wrong or Tavily's server cannot be reached, the agent is still told it is there, and the run says nothing about it.

## Desired behavior

When Tavily rejects the key or cannot be reached, the run carries on with plain web search and the run says Tavily was unavailable, with the reason.

## Definition of done

```gherkin
Scenario: Rejected key
  Given a wrong key is saved as "Playout Tavily"
  When autopilot researches with Claude Code
  Then the research still finishes with plain web search
  And the run says Tavily was unavailable because the key was refused
```
