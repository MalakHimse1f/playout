# PL-423: A failed old phone build gives no branch name and no Needs a person

Bug
Category: Minor bugs
Parent: PL-154
Serves: Better tools
Changes: Backlog/phone builds

## Current behavior

Found by the PL-154 run and review (2026-12-06). A failed or stopped phone build from before PL-096, with no work-tree record, says only "It ended failed." with no Needs a person and no branch name, unlike a finished one.

## Desired behavior

Every old build without a work-tree record shows Needs a person and its branch name.

## Definition of done

```gherkin
Scenario: Old failed build
  Given a failed phone build from before work trees were recorded
  When I open the project page
  Then its card says Needs a person and names its branch
```
