# PL-126: Custom checklist definitions can't be seen or edited in Settings

Bug
Category: Moderate bugs
Parent: PL-079
Serves: Better tools
Changes: Settings/Playbook checklists

## Current behavior

Custom checklist definitions (`playbook.checklistDefs`) have no place in the Playbook section, and custom items picked in `checklists` don't show either. Show me for a checklistDefs problem marks the Decision checklists row, but the fix can only be made in playout.json. Found by the PL-079 runner, 2026-12-05.

## Desired behavior

The Playbook section lists custom checklist definitions and their items, and a bad one can be removed in the page.

## Definition of done

```gherkin
Scenario: Remove a bad definition
  Given playout.json has a custom checklist definition with a problem
  When the owner follows Show me
  Then they see that definition and can remove it in the page
```
