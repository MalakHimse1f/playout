# PL-522: The open feature's Agent activity row names the agent twice

Bug
Category: UI/UX
Parent: PL-239
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-239 run and review (2026-12-06). The open feature's Agent activity row says the agent twice, as in "claude · haiku · Working with claude haiku low".

## Desired behavior

The row names the agent once.

## Definition of done

```gherkin
Scenario: The agent is named once in the open feature's row
  Given a job on the open feature is working with claude haiku low
  When Agent activity shows its row
  Then the row names "claude haiku" once
```
