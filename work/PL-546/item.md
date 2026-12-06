# PL-546: Exclusions that differ only in case or punctuation both show on an item

Bug
Category: Minor bugs
Parent: PL-222
Serves: Better tools
Changes: Backlog/item list

## Current behavior

Found by the PL-222 run and review (2026-12-06). Duplicate exclusions on an item are removed only when they match exactly, so "Accounts" from the spec and "accounts." from the item both appear in what is not in it.

## Desired behavior

Exclusions that differ only in case, spacing or end punctuation are shown once.

## Definition of done

```gherkin
Scenario: Near-duplicate exclusions show once
  Given the spec excludes "Accounts" and the item excludes "accounts."
  When the person opens the item on the Backlog step
  Then "Accounts" is listed once under what is not in it
```
