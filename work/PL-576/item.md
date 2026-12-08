# PL-576: A research run's error output drops lines with "Bearer " but keeps a bare Tavily key

Bug
Category: Minor bugs
Parent: PL-200
Serves: Better tools
Changes: flow concept autopilot tools

## Current behavior

Found by the PL-200 run and review of PR #4 (2026-12-08). When a run fails, its error output is cleaned of any line containing "Bearer ". A Tavily key printed on its own (for example a `tvly-` key in an error message) would still be shown and kept.

## Desired behavior

The error output of a run with connected keyed tools has each of that run's exact keys replaced before it is shown or kept.

## Definition of done

```gherkin
Scenario: Key in an error
  Given a run with Tavily connected
  When the agent's error output contains the exact Tavily key
  Then the error shown and kept has the key replaced
```
