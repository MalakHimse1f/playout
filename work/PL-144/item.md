# PL-144: Updates for no feature never leave the waiting folder

Bug
Category: Moderate bugs
Parent: PL-085
Serves: Better tools
Changes: Backlog/waiting updates

## Current behavior

An update file whose order belongs to no feature, or to a deleted feature, is never taken or moved (`src/server/updates.js` ~96). It counts toward the 500-file cap forever and nothing in Playout can clear it. Found by the PL-085 run and review, 2026-12-05.

## Desired behavior

Updates that no feature can take are listed with the reason and can be cleared from Playout, and stop counting toward the cap once cleared.

## Definition of done

```gherkin
Scenario: Update for a deleted feature
  Given an update names an order of a feature that was deleted
  When the owner opens the Backlog
  Then it is listed with why it can't be taken, and the owner can clear it
```
