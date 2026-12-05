# PL-029: Decide how build checks apply to multiple code folders

Enhancement

## Desired behavior

Decided 2026-12-04 by the orchestrator for Lane (overnight run; Lane may change it): Each check belongs to a named code folder, and the first folder is the default, so existing projects behave as today. A build runs the checks of every folder it changed, and Build and Review name each check's folder and show changed folders with no checks as not covered.

The question was: Should checks be assigned to named code folders, run in every changed folder, or stay in the first folder?

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): The first folder keeps the build, test and screenshot commands of "checks", so saved settings work unchanged; another folder gets its own build and test commands under "checks.folders", keyed by its label, set in Settings → Checks. The first folder's checks always run; another folder's run when a Playout build changed it. Playout tells by comparing a print of each folder before and after every build call: for a folder under git, the tree HEAD has for it and git's list of changed files with their sizes and times; for a folder outside git, every file's size and time, read without blocking, and past 20,000 files the folder counts as changed. When the agent reports its own first-folder checks passed, Playout runs only the other changed folders' checks after the call. A folder renamed in settings keeps its check commands. A review runs the checks of every folder the feature's builds changed, or of every folder that has checks when no Playout build was recorded (a build outside Playout).

```gherkin
Scenario: Build a change in another folder
  Given a project has labeled code folders and configured checks
  When a build changes code outside the first folder
  Then the review shows the checks that apply under the chosen folder policy
```

## Desired user experience and UI

Build and Review continue to show check results. On a multi-folder project, the results identify the code folder each check covers.

## Definition of done

```gherkin
Scenario: Understand check coverage
  Given a feature changes the second folder
  When the user opens Build or Review
  Then the result identifies where applicable checks ran and makes uncovered folders apparent
```
