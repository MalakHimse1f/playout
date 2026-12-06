# PL-539: Agent activity rows show the feature's id instead of its title

Bug
Category: UI/UX
Parent: PL-236
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the browser check of Agent activity with real agents (2026-12-06). Agent activity rows name a feature by its id, cut short, as in "a-tiny-app-for-casual-hikers-to-save-a-t", instead of by its title.

## Desired behavior

Each Agent activity row names its feature by the feature's title.

## Definition of done

```gherkin
Scenario: An Agent activity row names the feature by title
  Given a run for the feature titled "A tiny app for casual hikers to save a trail"
  When the person opens Agent activity
  Then the run's row names "A tiny app for casual hikers to save a trail"
  And not the feature's id
```
