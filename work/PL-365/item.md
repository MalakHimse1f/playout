# PL-365: Adding a project doesn't say which features were left with out-of-date orders

Bug
Category: Minor bugs
Parent: PL-169
Serves: Better tools
Changes: flow order rebuild

## Current behavior

Found by the PL-169 run and review (2026-12-06). The add-project response lists the features it rebuilt but not which ones were left with out-of-date order files.

## Desired behavior

The add-project response and its message name the features whose orders are out of date.

## Definition of done

```gherkin
Scenario: Add a project with a blocked order file
  Given a fresh checkout where one feature's order file can't be written
  When the owner adds the project
  Then the message names that feature as having out-of-date orders
```
