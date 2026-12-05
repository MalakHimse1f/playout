# PL-159: Broken backlog rows give the wrong refusal or none at build

Bug
Category: Moderate bugs
Parent: PL-103
Serves: Better tools
Changes: flow backlog file

## Current behavior

Answering a decision on a row whose folder is missing fails with 409 `missing-item` ("item.md is missing") instead of `missing-folder`, because `refuseBrokenItem` runs before the folder check in `answerItemDecision` (`src/server/repository.js` ~338; `setStatus` checks the folder first at ~288). Starting a build checks that the item is waiting and has its full form but never the row's `readOnly`, so an item.md with Git conflict markers can still start a build. docs/REPOSITORY-FORMAT.md section 6 does not name a missing folder or missing item.md as read-only causes; changing that contract needs Lane. Found by the PL-103 run and review, 2026-12-05.

## Desired behavior

Every write path, including a build start, refuses a read-only row with the reason that names the actual problem.

## Definition of done

```gherkin
Scenario: Build on a row with conflict markers
  Given a waiting item whose item.md has Git conflict markers
  When someone starts a build for it
  Then the build is refused and names the conflict
  And no build starts
```
