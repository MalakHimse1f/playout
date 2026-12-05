# PL-092: Build work trees lack ignored files the checks need

Bug

## Current behavior

A fresh build work tree has no node_modules, .env or other files git ignores, so project checks that pass in the owner's folder can fail there and the item is never offered for merge. Found by the PL-047 run and review, 2026-12-05.

## Desired behavior

Builds in a work tree can run the same checks as the owner's folder, through a setup step or by linking ignored files, and the build note says what was done.

## Definition of done

```gherkin
Scenario: Checks pass in the work tree
  Given a project whose checks need installed packages ignored by git
  When a build runs in its own work tree
  Then the project checks run as they do in the owner's folder
```
