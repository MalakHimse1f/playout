# PL-326: playout attempt with an ACP agent fails on a sample with agent settings

Bug
Category: Minor bugs
Parent: PL-316
Serves: Better tools
Changes: flow attempts

## Current behavior

Found by the PL-316 run (2026-12-06). `playout attempt` with an ACP agent and a sample that contains agent settings fails at run time, and `--trust` covers only commands, not agent settings.

## Desired behavior

An attempt's `--trust` also trusts the sample's agent settings for that attempt only, and without it the attempt says what needs trusting before starting.

## Definition of done

```gherkin
Scenario: Attempt with Gemini on a sample with .gemini/settings.json
  Given a sample with .gemini/settings.json
  When the owner runs playout attempt with Gemini and --trust
  Then the attempt runs
```
