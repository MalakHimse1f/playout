# PL-093: Feature work trees and branches are never cleaned up

Bug

## Current behavior

Work trees and playout/ branches for features that are never merged, or are deleted, stay forever. There is no way to discard one without merging; one removed by hand is replaced on the next build; when one part of a multi-repository work tree goes missing, a new one is made and the old parts and branch stay. Found by the PL-047 run and review, 2026-12-05.

## Desired behavior

A feature's work tree can be discarded from Playout with a confirmation, deleted features drop theirs, and a rebuilt work tree removes the parts it replaces.

## Definition of done

```gherkin
Scenario: Discard a feature's work tree
  Given a feature has a build work tree that will not be merged
  When the owner discards it and confirms
  Then its work tree and branch are removed and the owner's folder is unchanged
```
