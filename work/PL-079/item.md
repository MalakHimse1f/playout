# PL-079: Some Playbook problems point nowhere in the section

Bug

## Current behavior

Found by the PL-022 runner, 2026-12-05:
- Blocking problems from `playbook.backingRules`, `playbook.checklistDefs` and `playbook.outputs.*` mark no part of the Playbook section, so "Show me" only scrolls to the list of problems.
- The backing-rule chooser lets the user add a rule with a single role, which validation then rejects.

Reproduced 2026-12-05 on a copy of the habit-tracker sample: backing-rule and checklist-definition problems marked nothing; output problems were already marked on Output mapping. The chooser always adds product and engineering to a new rule, so a one-role rule cannot be picked there today (only by editing playout.json).

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): custom checklist definitions have no inputs of their own, so their problems mark the Decision checklists row. Backing-rule problems mark the list of rules (Show me focuses the first rule's remove button). Add rule is held by the playbook's own checks on the rule it would add, even though the chooser cannot produce a one-role rule today.

## Desired behavior

Every blocking Playbook problem marks the input that causes it, and the backing-rule chooser holds Add rule until the rule is valid.

## Definition of done

```gherkin
Scenario: Show me a blocking rule
  Given a backing rule, checklist definition or output setting blocks saving
  When the user chooses Show me
  Then the Playbook section scrolls to and marks the input that needs a change

Scenario: Add a backing rule
  Given the user has picked only one role for a new backing rule
  When they look at Add rule
  Then Add rule is held until a valid rule is picked
```
