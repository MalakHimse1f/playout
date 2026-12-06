# PL-536: backlog.json can list a next-slice item's work order that its own work_orders list leaves out

Bug
Category: Moderate bugs
Parent: PL-528
Serves: Better tools
Changes: flow backlog write

## Current behavior

Found by the PL-528 run and review (2026-12-06). After Write, backlog.json can name a work order under a next-slice item that the file's own work_orders list does not contain, so the two parts of one file disagree about which work orders exist.

## Desired behavior

Every work order an item in backlog.json names is in the file's work_orders list, and the write refuses or repairs a record where it is not.

## Definition of done

```gherkin
Scenario: Every work order an item names is listed
  Given a feature with a next slice whose items have work orders
  When the person writes its backlog proposal
  Then every work order named under an item in backlog.json is in its work_orders list
```
