# PL-329: node_modules inside an agent settings folder is left out of its trust check

Bug
Category: Minor bugs
Parent: PL-316
Serves: Better tools
Changes: flow command trust

## Current behavior

Found by the PL-316 review (2026-12-06). When hashing an agent settings folder (such as `.opencode`), `node_modules` is skipped, so a committed module a plugin imports can change without a new prompt.

## Desired behavior

Committed files under node_modules in a settings folder count toward its trust.

## Definition of done

```gherkin
Scenario: A committed plugin dependency changes
  Given the owner trusted a .opencode folder with a committed node_modules
  When a pull changes a file in that node_modules
  Then Playout asks to trust the folder again
```
