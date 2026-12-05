# PL-127: Output mapping squashes the Choose picker for a disallowed source field

Bug
Category: UI/UX
Parent: PL-079
Serves: Better tools
Changes: Settings/Playbook output mapping

## Current behavior

In Settings > Playbook > Output mapping, a mapping whose source field isn't allowed shows its "Choose" picker squashed onto two lines. Found by the PL-079 runner, 2026-12-05.

## Desired behavior

The picker keeps its normal one-line size, and the problem shows beside it.

## Definition of done

```gherkin
Scenario: Disallowed source field
  Given an output mapping's source field isn't allowed
  When the owner opens Output mapping
  Then the Choose picker is on one line at its normal width
```
