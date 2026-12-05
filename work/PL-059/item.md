# PL-059: Broken files stay writable

Bug

## Source

Final judge panel on PL-050 (GPT-6.2 sol), 2026-12-04. Not yet reproduced by the orchestrator.

## Desired behavior

docs/REPOSITORY-FORMAT.md section 6: a file with conflict markers, invalid shape or a colliding ID is shown as a visible conflict, read only, with its problem. The judge found four cases that stay writable:

- An `item.md` with Git conflict markers reads as ordinary text and the item can be started.
- A record whose entry for one decision is malformed (for example a choice set to `[]` inside `choices`) reads normally and accepts a comment.
- A backlog row whose `work/<ID>/` folder is missing leaves the whole backlog writable, so another row's status can be changed.
- A UI refactor whose `current.html` points to a missing image can move to In progress.
