# PL-231: Ask's changes skip autopilot's stricter drawing checks

Bug
Category: Moderate bugs
Serves: Better tools
Changes: flow concept change checks

## Current behavior

Since PL-208 (2026-12-05): autopilot's drawing workers are sent back when a screen has visible text outside every data-el or an icon with no name (aria-label or alt). A change asked for from Ask (src/server/concept-change.js, owned by PL-186 at the time) still runs the older checks, so a change can add text the spec cannot name and icons the spec cannot describe.

## Desired behavior

A change from Ask is checked like autopilot's drawing: every visible text inside a data-el and every icon named, for the screens it changes.

## Definition of done

```gherkin
Scenario: A change adds an unnamed icon
  Given a drawn concept with every text and icon named
  When I ask for a change and the agent adds an svg icon with no aria-label
  Then the agent is asked to name the icon
  And the saved screen names it
```
