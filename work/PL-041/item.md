# PL-041: Verify real builders can change the second code folder

Enhancement
Category: Minor bugs
Serves: Better tools
Changes: flow builder second folder

## Desired behavior

```gherkin
Scenario: Build outside the first folder
  Given a project has two labeled code folders and an order belongs to the second
  When Claude Code and Codex each run the order in equivalent fixtures
  Then each changes and reports on the second folder
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Review the changed files
  Given both runs are complete
  When the owner compares their changes
  Then the results show the intended changes in the second folder and an untouched first folder
```
