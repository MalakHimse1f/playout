# PL-139: A dismissed report with no order disappears from view

Bug
Category: Moderate bugs
Parent: PL-084
Serves: Better tools
Changes: Backlog/answered reports

## Current behavior

A report that names a feature but no order can be dismissed from the Backlog summary, and then shows nowhere, because the answered list only looks reports up by order. Found by the PL-084 runner, 2026-12-05.

## Desired behavior

Answered reports without an order stay visible in the feature's answered list, with their outcome.

## Definition of done

```gherkin
Scenario: Dismiss a feature-only report
  Given a report names a feature but no order
  When the owner dismisses it
  Then it shows in that feature's answered reports as dismissed
```
