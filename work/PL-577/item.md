# PL-577: Reading a saved key on Windows can delay a research run's first step by up to 8 seconds

Bug
Category: Minor bugs
Parent: PL-200
Serves: Better tools
Changes: flow concept autopilot tools

## Current behavior

Found by the PL-200 run and review of PR #4 (2026-12-08). On Windows, reading "Playout Tavily" from Credential Manager starts PowerShell, which can take up to 8 seconds before the run's first step appears.

## Desired behavior

Reading the key does not hold up the run's first step: the run shows its first step at once and reads the key alongside it.

## Definition of done

```gherkin
Scenario: Run starts at once
  Given Playout runs on Windows and the search tool is on
  When autopilot starts
  Then its first step shows within a second
  And Tavily is still connected when a key is saved
```
