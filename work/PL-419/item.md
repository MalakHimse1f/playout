# PL-419: A phone build's item is Done before the build is merged, and stays Done after Discard

Bug
Category: Moderate bugs
Parent: PL-154
Serves: Better tools
Changes: Backlog/phone builds

## Current behavior

Found by the PL-154 run and review (2026-12-06). A passing phone build moves its item to Done before it is merged. Since PL-154 added Discard, discarding such a build, or never merging it, leaves the backlog saying Done for work that was thrown away.

## Desired behavior

An item moves to Done when its build is merged; a passing build waits at a ready status, and Discard moves the item back.

## Definition of done

```gherkin
Scenario: Discard a passing build
  Given a phone build passed its checks
  When the owner discards it
  Then its item is no longer Done
```
