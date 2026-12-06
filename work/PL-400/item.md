# PL-400: A swap that can't replace previous/ loses Undo without a word

Bug
Category: Moderate bugs
Parent: PL-209
Serves: Better tools
Changes: flow concept change swap

## Current behavior

Found by the PL-209 run and review (2026-12-06). When a change's swap completes but moving `.next/previous` to `previous/` fails (for example a brief Windows EPERM), the revision before is thrown away instead of kept for a retry, and the change reports success while Undo silently disappears. This predates PL-209.

## Desired behavior

The revision before is kept until it is in place, the move is retried, and if Undo is lost the change says so.

## Definition of done

```gherkin
Scenario: previous/ is busy
  Given previous/ is briefly locked by another program
  When a concept change finishes
  Then Undo is still available after the retry, or the change says Undo was lost
```
