# PL-059: Broken files stay writable

Bug

## Current behavior

Found by the final judge panel on PL-050 (GPT-6.2 sol), 2026-12-04. Not yet reproduced by the orchestrator. The judge found four cases that stay writable:

- An `item.md` with Git conflict markers reads as ordinary text and the item can be started.
- A record whose entry for one decision is malformed (for example a choice set to `[]` inside `choices`) reads normally and accepts a comment.
- A backlog row whose `work/<ID>/` folder is missing leaves the whole backlog writable, so another row's status can be changed.
- A UI refactor whose `current.html` points to a missing image can move to In progress.

## Desired behavior

docs/REPOSITORY-FORMAT.md section 6: a file with conflict markers, invalid shape or a colliding ID is shown as a visible conflict, read only, with its problem.

## Definition of done

```gherkin
Scenario: Conflict markers make an item read only
  Given an item.md contains Git conflict markers
  When Playout reads the backlog
  Then the item shows as a conflict with its problem
  And it cannot be started

Scenario: A malformed decision entry makes the record read only
  Given a record whose choices entry for one decision is malformed
  When a person tries to comment
  Then the record shows as a conflict and the comment is refused

Scenario: A missing item folder is a visible conflict
  Given a backlog row whose work folder is missing
  When Playout reads the backlog
  Then that row shows as a conflict with its problem
  And the backlog follows section 6 for what stays writable

Scenario: A UI refactor with a missing image cannot start
  Given a UI refactor whose current.html points to a missing image
  When a person tries to move it to In progress
  Then it is refused with the missing image named
```
