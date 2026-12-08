# PL-602: The written spec calls demoted conventions and settled rules general practice and does not show why

Bug
Category: UI/UX
Parent: PL-439
Serves: Better tools
Changes: flow written spec

## Current behavior

Found by the PL-439 run and review of PR #8 (2026-12-08). When a convention or settled rule is demoted because its cited file does not say it, the written spec counts it under "general practice, not stated by this project" and does not show the reason, so the reader cannot tell it was claimed and not found.

## Desired behavior

The written spec lists such lines as unconfirmed claims with their reason (for example "PROJECT.md does not mention sqlite"), apart from general practice.

## Definition of done

```gherkin
Scenario: Demoted convention in the spec
  Given a convention citing PROJECT.md was demoted because PROJECT.md does not say it
  When the spec is written
  Then the spec lists it as an unconfirmed claim with that reason
  And not as general practice
```
