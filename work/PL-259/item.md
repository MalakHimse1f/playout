# PL-259: A slice with no work orders shows Review the build disabled

Bug
Category: Minor bugs
Parent: PL-135
Serves: Better tools
Changes: Backlog/Review the build action

## Current behavior

Found by the PL-135 review (2026-12-05). PL-135 decided that Review the build is hidden, not shown disabled, until the slice has a build. A slice with zero work orders still shows it, disabled.

## Desired behavior

A slice with no work orders hides Review the build like any other unbuilt slice.

## Definition of done

```gherkin
Scenario: A slice with no work orders
  Given the current slice has no work orders
  When I open the Backlog
  Then Review the build is not shown
```
