# PL-337: A folder placed where a deleted work tree used to be inherits its repository's agent settings trust

Bug
Category: Moderate bugs
Parent: PL-327
Serves: Better tools
Changes: flow command trust

## Current behavior

Found by the PL-327 review (2026-12-06). A work tree whose folder was deleted but never pruned still has its entry under `.git/worktrees/`, which names the old path. A different folder later placed at that exact path, with a `.git` file naming that entry, is taken as a work tree of the trusted repository and inherits its agent settings trust. git treats such a folder the same way.

## Desired behavior

A work tree counts only when its entry's HEAD and the folder agree, or stale entries are pruned before the check, so a stranger's folder at an old path asks again.

## Definition of done

```gherkin
Scenario: Stranger folder at a stale work tree path
  Given a trusted repository's work tree folder was deleted without pruning
  And an unrelated folder with the same agent settings is unpacked at that path
  When the owner builds it
  Then Playout asks to trust its agent settings
```
