# PL-332: A deleted feature's work tree is kept forever when another feature has an order with its id

Bug
Category: Minor bugs
Parent: PL-151
Serves: Better tools
Changes: flow work tree cleanup

## Current behavior

Found by the PL-151 review (2026-12-06). `featureGone` matches a record by any `"id": "<feature>"` line, including nested order ids. If another feature has an order with the same id as a deleted feature, the deleted feature's work tree is kept forever. It is safe, but cleanup never happens.

## Desired behavior

Only a record's own top-level id counts as a copy of the feature.

## Definition of done

```gherkin
Scenario: An order shares a deleted feature's id
  Given feature habit-log was deleted everywhere
  And another feature has an order with id habit-log
  When the next build runs
  Then habit-log's work tree is dropped
```
