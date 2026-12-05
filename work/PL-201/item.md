# PL-201: Autopilot tool picks: recommendation ignores effort, web sources offered without web, saved tools reorder

Bug
Category: Moderate bugs
Parent: PL-183
Serves: Better tools
Changes: Brief/concept autopilot picker

## Current behavior

Since PL-183: the Visual design "Recommended" tag goes by model name only, not by high effort or higher (`src/core/autopilot.js` recommendedForVisual ~180); custom web sources and git skills are offered to a route that cannot browse (`runTools` ~75), so the agent is told to fetch what it cannot reach; a custom tool kept in local.json moves to the end of the list after a save. Found by the PL-183 run and review, 2026-12-05.

## Desired behavior

The tag needs a recommended model at high effort or higher, custom web tools are offered only to routes that can browse (and marked so in Advanced), and saved tools keep their place.

## Definition of done

```gherkin
Scenario: Effort counts
  Given Claude Opus chosen for visual design at medium effort
  When I open the Visual design picker
  Then Opus at medium is not tagged Recommended
```
