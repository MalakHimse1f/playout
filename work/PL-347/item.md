# PL-347: Git's text in merge refusals can still carry parts of local paths

Bug
Category: Minor bugs
Parent: PL-152
Serves: Better tools
Changes: Backlog/merge and discard dialogs

## Current behavior

Found by the PL-152 run and review (2026-12-06). Expected merge refusals keep git's first line with paths cut to their last part, but unquoted paths and double-quoted paths with spaces are only partly cleaned (a user-name fragment can remain), and `~/` paths are kept. The page is owner-only.

## Desired behavior

No part of a local path above the repository remains in a refusal.

## Definition of done

```gherkin
Scenario: Path with spaces in git's message
  Given git's refusal names "C:/Users/Some One/app/file.txt"
  When the refusal reaches the page
  Then it names only file.txt
```
