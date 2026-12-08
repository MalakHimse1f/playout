# PL-578: A merge refusal shows git's raw "not uptodate" text and advises setting changes aside when that does not help

Bug
Category: UI/UX
Parent: PL-343
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-343 run and review of PR #5 (2026-12-08). Since the merge back moves main with lower-level git commands, a refusal for an uncommitted edit in the way quotes git's "Entry 'a.txt' not uptodate. Cannot merge." instead of "Your local changes would be overwritten", with no full stop after it. "Commit or set aside your changes" is also shown when a file is held open, the index is locked or main moved meanwhile, where it does not help.

## Desired behavior

The refusal says in plain words which of the owner's files is in the way and ends each sentence with a full stop. The advice matches the cause: commit or set aside changes only for an edit in the way; wait and try again for a held file, a locked index or a busy branch; reload for main that moved.

## Definition of done

```gherkin
Scenario: Edit in the way
  Given the owner has an uncommitted edit to a file the build changes
  When the owner merges the build back
  Then the refusal names that file as having uncommitted changes in the way
  And it says to commit or set them aside

Scenario: Held file
  Given a file the build changes is held open by another program
  When the owner merges the build back
  Then the refusal says the file is in use and to try again
  And it does not say to commit or set aside changes
```
