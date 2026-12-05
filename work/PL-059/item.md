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

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a row whose `work/<ID>/` folder is missing is read only on its own; the rest of BACKLOG.md stays writable. Section 6 makes a file read only when Playout cannot read it with certainty, and a missing folder does not stop Playout from reading the table: every other row's cell is found and patched alone (section 6, status cell writes). The row carries `readOnly: true` and its problem, as does a row whose `item.md` has Git conflict markers. To make the whole backlog read only instead, set the backlog's `readOnly` when any row has no folder.

Reproduced 2026-12-05: all four cases stayed writable on disposable copies before this fix.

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
