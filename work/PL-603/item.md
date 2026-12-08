# PL-603: A stated rule demoted by the evidence check disappears from every work order's Project rules

Bug
Category: Moderate bugs
Parent: PL-439
Serves: Better tools
Changes: flow work orders

## Current behavior

Found by the PL-439 run and review of PR #8 (2026-12-08). When the PL-439 check demotes a convention because its cited file does not say it, the rule drops out of the Project rules of every work order, so builders never see it, not even as something to confirm.

## Desired behavior

A demoted rule stays in the work orders' Project rules marked as unconfirmed, with its reason, until engineering confirms or drops it.

## Definition of done

```gherkin
Scenario: Demoted rule in a work order
  Given a convention citing PROJECT.md was demoted by the evidence check
  When work orders are written
  Then each order's Project rules lists it as unconfirmed with its reason
```
