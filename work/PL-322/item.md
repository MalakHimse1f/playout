# PL-322: playout attempt --trust leaves its output folder trusted forever

Bug
Category: Minor bugs
Parent: PL-148
Serves: Better tools
Changes: flow command trust

## Current behavior

Found by the PL-148 review (2026-12-06). `playout attempt --trust` adds its output folder to `trusted-commands.json` and never removes it.

## Desired behavior

Trust given for an attempt ends with the attempt.

## Definition of done

```gherkin
Scenario: Run an attempt with --trust
  Given the owner runs playout attempt --trust
  When the attempt finishes
  Then trusted-commands.json has no entry for its output folder
```
