# PL-315: A cloned record.json can still override routing and research settings

Bug
Category: Moderate bugs
Parent: PL-148
Serves: Better tools
Changes: flow slice settings

## Current behavior

Found by the PL-148 run and review (2026-12-06). `settingsForSlice` spreads a feature's `handoff.policy` over the project settings. PL-148 made the project's own `checks` always win, but a cloned `record.json` can still override routing (which agents and models run) and research settings.

## Desired behavior

A slice's frozen policy can only narrow what the project allows; agent routing and research always come from the project settings on this machine.

## Definition of done

```gherkin
Scenario: A cloned record with its own routing
  Given a cloned record.json's handoff.policy names a different builder agent
  When the owner builds the slice
  Then the builder named in the project settings runs
```
