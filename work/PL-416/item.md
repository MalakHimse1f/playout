# PL-416: A staged transaction carried in a cloned repository's .playout folder is replayed

Bug
Category: Moderate bugs
Parent: PL-153
Serves: Better tools
Changes: flow transaction recovery

## Current behavior

Found by the PL-153 run and review (2026-12-06). A crash leftover in the repository's `.playout/` (the old location, which can come with a clone) is still replayed or put back, so a cloned repository can make Playout write anything inside `.playout/`. This predates PL-153.

## Desired behavior

Leftovers in the repository's .playout folder are never replayed; they are moved aside and logged.

## Definition of done

```gherkin
Scenario: Clone brings a staged transaction
  Given a cloned repository's .playout folder holds a staged transaction
  When Playout first reads the project
  Then the transaction is not applied and recovery.log says it was set aside
```

Update from PL-157 (2026-12-06): a repository leftover can no longer write `local.json` or any file outside its kind; it is dropped whole and logged. A leftover naming files its kind may write (for example `playout.json`, or local-only files like `requests.json` and `profile/proposals`) is still replayed. The remaining fix is to set aside every leftover found in the repository's `.playout/`.
