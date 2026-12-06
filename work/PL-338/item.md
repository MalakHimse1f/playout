# PL-338: On macOS a project reached through a differently cased path asks for agent settings trust again

Bug
Category: Minor bugs
Parent: PL-327
Serves: Better tools
Changes: flow command trust

## Current behavior

Found by the PL-327 review (2026-12-06). The repository identity in the agent settings trust key is lowercased on Windows but not on macOS, where folder names usually ignore case too. A project opened through a differently cased path asks for trust again. It is safe, only redundant.

## Desired behavior

The same repository reached through any casing of its path is one repository for trust on case-insensitive file systems.

## Definition of done

```gherkin
Scenario: Different casing on macOS
  Given the owner trusted agent settings in ~/Code/app
  When the owner builds the same project opened as ~/code/app
  Then Playout does not ask again
```
