# PL-135: Backlog offers Review the build on an unbuilt slice

Bug
Category: Serious bugs
Parent: PL-081
Serves: Better tools
Changes: Backlog/Review the build action

## Current behavior

The Backlog offers "Review the build" on a freshly planned slice 2 where nothing is built yet (not checked whether this predates PL-081). Found by the PL-081 run and review, 2026-12-05.

## Desired behavior

Review the build is offered only once the current slice has a build.

## Definition of done

```gherkin
Scenario: Freshly planned slice 2
  Given the user just started the next round and nothing is built
  When they open the Backlog
  Then Review the build is not offered
```
