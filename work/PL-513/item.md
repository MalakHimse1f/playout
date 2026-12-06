# PL-513: A finished run whose stages the playbook all skipped is named just "Run" in Agent activity

Bug
Category: Minor bugs
Parent: PL-236
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-236 run and review (2026-12-06). A finished run whose stages were all skipped by the playbook is named just "Run" in Agent activity, instead of the range that was asked for.

## Desired behavior

A run that ran no stages because the playbook skipped them is named by the range that was asked for.

## Definition of done

```gherkin
Scenario: A run with every stage skipped is named by its range
  Given the playbook skips every stage a run asked for
  When the run finishes
  Then its Agent activity row is named by the range that was asked for
  And it is not named "Run"
```
