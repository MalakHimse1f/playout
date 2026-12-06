# PL-474: A failed change's message has no period between the disk error and the concept is as it was

Bug
Category: Minor bugs
Parent: PL-210
Serves: Better tools
Changes: flow concept change

## Current behavior

Found by the PL-210 run and review (2026-12-06). When a change fails on a disk error, its message runs the error into "<concept> is as it was." with no period between them.

## Desired behavior

The disk error ends with a period before "<concept> is as it was."

## Definition of done

```gherkin
Scenario: Change fails on a disk error
  Given a change that cannot write its screens
  When the change fails
  Then the message has a period between the disk error and "is as it was."
```
