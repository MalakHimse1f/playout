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

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a git failure the merge does not expect is reported as a refusal (409) in one plain sentence that names the repository it stopped in, with no text from git at all, so neither git's wording nor a local path reaches the page. The refusals the merge does expect, such as a target branch that cannot be moved, keep git's first line as its reason, without its "fatal:" or "error:" label and with every local path cut to its last part. The conversion is in `mergeSpace` in `work-trees.js`, which both the feature merge and the phone build merge call.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a merged part whose work tree was removed by hand counts as finished, not lost. The merge, its retry, the check for edits since the review, and Review's Ready to merge area skip it (Review offers the merge again, not only Discard), and the merge prunes it and deletes its branch at the end. A new build still starts a whole new work tree when any part was removed by hand, merged or not, as it did before, because a build needs every repository's work tree.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): every refusal of a merge after some parts merged, in that try or an earlier one, ends with which parts were merged and which were not, using the wording PL-095 chose ("app was merged into main. server was not merged."). The dialogs and the Ready to merge area say it in the present ("app is merged into main (abc1234) and stays merged. server is not merged yet.").

## Definition of done

```gherkin
Scenario: Discard after a partial merge
  Given the first of two repositories merged and the second did not
  When the owner opens Discard or Copy instructions
  Then both say the first part is merged and stays merged
```
