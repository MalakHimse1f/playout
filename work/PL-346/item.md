# PL-346: Some merge refusals after a partial merge say something untrue

Bug
Category: Moderate bugs
Parent: PL-152
Serves: Better tools
Changes: Backlog/merge and discard dialogs

## Current behavior

Found by the PL-152 run and review (2026-12-06). A file-system failure while cleaning up after a full merge, or while recording a part as merged, is reported as "Git stopped unexpectedly... nothing was merged", which is untrue. A merged part whose repository can't be reached gives "There is no branch main in app. Nothing was merged. app was merged into main...", which contradicts itself. If every part is recorded as merged, the suffix ends with " was not merged." and no name. The original error behind an unexpected failure is not logged anywhere.

## Desired behavior

Every refusal matches what happened, and the original error is written to the server log (never to the page).

## Definition of done

```gherkin
Scenario: Clean-up fails after a full merge
  Given every part merged
  When removing a work tree fails
  Then the message says everything merged and the clean-up did not finish
  And the original error is in the server log
```
