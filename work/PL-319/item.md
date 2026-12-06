# PL-319: Saving settings can trust a command that a pull changed in the same instant

Bug
Category: Minor bugs
Parent: PL-148
Serves: Better tools
Changes: flow command trust

## Current behavior

Found by the PL-148 review (2026-12-06). When the owner saves settings, Playout trusts the commands by reading the settings again after committing, so a pull landing in that instant would be trusted too.

## Desired behavior

Trust is taken from the exact files the save wrote.

## Definition of done

```gherkin
Scenario: A pull during a save
  Given the owner saves a test command
  And a pull changes the build command at the same moment
  When the next build starts
  Then Playout asks to trust the pulled build command
```
