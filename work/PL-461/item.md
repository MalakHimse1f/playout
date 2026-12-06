# PL-461: The Undo refusal does not name the running job beside its words

Bug
Category: Minor bugs
Parent: PL-397
Serves: Better tools
Changes: flow concept undo

## Current behavior

Found by the PL-397 run and review (2026-12-06). When a job starts while another runs, the refusal carries the running job's id and kind beside its words, so a page can follow it. The Undo refusal has the same words but no job beside them.

## Desired behavior

The Undo refusal carries the running job's id and kind beside its words, like refusals at job start.

## Definition of done

```gherkin
Scenario: Undo refused during Make a demo
  Given Make a demo is running on concept 1
  When the owner presses Undo
  Then the refusal carries the running job's id and kind
```
