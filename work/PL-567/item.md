# PL-567: Claude Code web research is told to use Brave or Firecrawl if their key is set where it runs, but it has no shell to read a key

Bug
Category: Moderate bugs
Parent: PL-200
Serves: Better tools
Changes: flow concept autopilot tools

## Current behavior

Found by the PL-200 run and review of PR #4 (2026-12-08). The search tool still tells the research agent: "If BRAVE_API_KEY, TAVILY_API_KEY or FIRECRAWL_API_KEY is set where you run, use that service". A Claude Code web research run has no shell, so it cannot read or use such a key, and the note sends it looking for one.

## Desired behavior

A research run is told only about the services it can actually use: a connected service by name, and nothing about keys it cannot read.

## Definition of done

```gherkin
Scenario: No unusable key hint
  Given the search tool is turned on and no Tavily key is saved
  When autopilot researches with Claude Code
  Then the research prompt does not ask the agent to look for BRAVE_API_KEY, TAVILY_API_KEY or FIRECRAWL_API_KEY
```
