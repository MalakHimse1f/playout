# PL-343: A fast-forward in the owner's folder can change files while the branch stays put

Bug
Category: Serious bugs
Parent: PL-152
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-152 run and review (2026-12-06). When the target branch is checked out in the owner's folder, the fast-forward runs there. If git updates the files and then cannot move the branch (for example a ref lock), the owner's folder could be left changed while main did not move. Not yet reproduced; check it first.

## Desired behavior

A merge into a checked-out branch either moves the branch and the files together or leaves both as they were.

## Definition of done

```gherkin
Scenario: Ref lock during the fast-forward
  Given main is checked out in the owner's folder and its ref is locked
  When the owner merges back
  Then the owner's files and main are both unchanged and the refusal says main is busy
```
