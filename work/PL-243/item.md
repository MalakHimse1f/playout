# PL-243: The repository format does not place out/generated.json

Bug
Category: Minor bugs
Parent: PL-049
Serves: Better tools
Changes: flow repository format

## Current behavior

Found by the PL-049 review (2026-12-05). Playout writes out/generated.json under PLAYOUT_HOME, but docs/REPOSITORY-FORMAT.md section 5 does not mark it canonical, generated or local-only.

## Desired behavior

Section 5 lists out/generated.json with its kind and where it lives.

## Definition of done

```gherkin
Scenario: Every Playout file has a home
  Given the files Playout writes today
  When a reader looks up out/generated.json in section 5
  Then it is marked canonical, generated or local-only, with where it lives
```
