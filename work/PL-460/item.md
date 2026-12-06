# PL-460: Refactor research and layout alternatives keep their own words when a step is running

Bug
Category: Minor bugs
Parent: PL-397
Serves: Better tools
Changes: flow job start refusals

## Current behavior

Found by the PL-397 run and review (2026-12-06). Two refusals that come before a job starts keep their own words instead of the plain-words busy refusal. src/server/refactor-research.js (about line 337) says "Research is already running for this feature." even when another kind of job is running, and src/server/layout-requests.js (about line 367) says only "Another run is going on this feature. Ask when that ends."

## Desired behavior

Both say what is running in the same plain words as other refusals, such as "Playout is still changing concept 1. Wait for it to finish, or stop it, then try again."

## Definition of done

```gherkin
Scenario: Research refused during a change
  Given a change to concept 1 is running on the feature
  When the owner starts refactor research
  Then the refusal says Playout is still changing concept 1
```
