# PL-152: After a partial merge, Discard, instructions and retries tell the old story

Bug
Category: Serious bugs
Parent: PL-095
Serves: Better tools
Changes: Backlog/merge and discard dialogs

## Current behavior

After a partial multi-repository merge (PL-095): the Discard dialog still says "not merged" and "with every commit on it" (`src/web/js/backlog/merge.js` ~58, ~61); the copied instructions still say "Nothing is merged yet." (`work-trees.js` ~205); an open Merge back dialog keeps the old facts until reopened; if a merged part's work tree is removed by hand every retry fails because it reads every part (`work-trees.js` ~351); an unexpected git failure in the merge loop reaches the page as a 500 with git's raw message. Found by the PL-095 run and review, 2026-12-05.

## Desired behavior

Every message after a partial merge says which parts are merged; retries skip merged parts whose tree is gone; unexpected git failures are reported in plain words.

## Definition of done

```gherkin
Scenario: Discard after a partial merge
  Given the first of two repositories merged and the second did not
  When the owner opens Discard or Copy instructions
  Then both say the first part is merged and stays merged
```
