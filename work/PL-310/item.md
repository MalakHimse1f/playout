# PL-310: Outcomes shows no repository for a monorepo package

Bug
Category: Minor bugs
Parent: PL-305
Serves: Better tools
Changes: Outcomes/delivery

## Current behavior

Found by the PL-305 run and review (2026-12-06). Outcomes reads delivery evidence only from a folder that is the top of its repository, so a code folder inside a larger repository shows "no-repo".

## Desired behavior

Outcomes reads evidence from the repository that holds the folder, limited to the folder's own commits.

## Definition of done

```gherkin
Scenario: Outcomes for packages/app
  Given a project whose code folder is packages/app inside a larger git repository with merged builds
  When I open Outcomes
  Then it shows the package's merge commits
```
