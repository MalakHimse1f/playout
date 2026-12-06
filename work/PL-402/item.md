# PL-402: One corrupt file stops or skips start-up recovery for more than itself

Bug
Category: Minor bugs
Parent: PL-209
Serves: Better tools
Changes: flow concept change swap

## Current behavior

Found by the PL-209 run and review (2026-12-06). A corrupt `projects.json` now stops start-up, because `listProjects()` runs outside the recovery's try. One corrupt `record.json` skips recovery for every feature of that project.

## Desired behavior

A corrupt file skips only what it describes, with a printed note, and start-up carries on.

## Definition of done

```gherkin
Scenario: One corrupt record
  Given one feature's record.json is corrupt and another feature has an interrupted swap
  When Playout starts
  Then the other feature's swap is settled
```
