# PL-093: Feature work trees and branches are never cleaned up

Bug

## Current behavior

Work trees and playout/ branches for features that are never merged, or are deleted, stay forever. There is no way to discard one without merging; one removed by hand is replaced on the next build; when one part of a multi-repository work tree goes missing, a new one is made and the old parts and branch stay. Found by the PL-047 run and review, 2026-12-05.

## Desired behavior

A feature's work tree can be discarded from Playout with a confirmation, deleted features drop theirs, and a rebuilt work tree removes the parts it replaces.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a discard (and the clean-up before a rebuild) goes ahead only when each work tree, commits and uncommitted files alike, is as Playout's last build, review or merge left it. Playout records it beside what the review saw (PL-094). Anything changed since refuses and names the files. A work tree made before this change has no record, so what is in it is taken as the build's and its uncommitted files are named in the dialog.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): Playout has no delete for features, so a feature counts as deleted when its record is gone from the project folder and from every non-playout branch of its repository. Its work tree is dropped at the next build in that project. A feature that is only on another branch keeps its work tree.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): when part of a work tree was removed by hand, the next build removes the rest and its branch, commits included, and starts a new one. It does not re-add the missing part on the old branch. If the rest has changes made outside Playout, the build stops and says so.

## Definition of done

```gherkin
Scenario: Discard a feature's work tree
  Given a feature has a build work tree that will not be merged
  When the owner discards it and confirms
  Then its work tree and branch are removed and the owner's folder is unchanged
```
