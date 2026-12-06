# PL-417: Transaction recovery drops leftovers on any path error and refuses a file named twice

Bug
Category: Minor bugs
Parent: PL-153
Serves: Better tools
Changes: flow transaction recovery

## Current behavior

Found by the PL-153 run and review (2026-12-06). Any error while resolving a staged path, such as EACCES, drops a crash leftover, not only an unsafe path. If the same file is named twice in one transaction, the save is refused.

## Desired behavior

Only unsafe paths drop a leftover (others are retried on the next read), and a file named twice is staged once with its last text.

## Definition of done

```gherkin
Scenario: Folder briefly unreadable
  Given a crash leftover names a file whose folder is briefly unreadable
  When recovery runs
  Then the leftover is kept for the next read
```
