# PL-290: Changing Playout's ignore rules is caught only by a hash test that does not say what else to update

Bug
Category: Minor bugs
Parent: PL-143
Serves: Better tools
Changes: flow tracking rules

## Current behavior

Found by the PL-143 review (2026-12-05). When `PROJECT_GITIGNORE` changes, only the hash-pin test catches it, and its message does not say to add the old text to `src/core/project-gitignore-history.js` and to update the sample project's `.gitignore`.

## Desired behavior

The failing test's message lists every place that must change with the rules.

## Definition of done

```gherkin
Scenario: Someone changes the ignore rules
  Given PROJECT_GITIGNORE is edited
  When the tests run
  Then the failure names the history file and the sample's .gitignore to update
```
