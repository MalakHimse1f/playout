# PL-031: Decide how to handle wrong-line reports whose line moved

Enhancement

## Desired behavior

Decided 2026-12-04 by the orchestrator for Lane (overnight run; Lane may change it): An unmatched report stays a record the owner keeps or dismisses with a reason. It cannot be pointed at another line. Re-pointing can be added later without changing stored reports.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): Keeping needs no action: the report stays open at the top of its work order, with its original wording and a note that it cannot be moved to another line. Its one action is "Dismiss with a reason" (stored as the existing `rejected` answer, marked `unmatched: true`). A dismissed report stays at the top of the order, greyed, with who dismissed it, when and why.

The question was: Should a reviewer be able to point an unmatched report at another line, or should it remain a record they can only keep with a reason?

```gherkin
Scenario: Report loses its location
  Given an outside report names an order and a line that no longer matches
  When the owner opens the report
  Then they can see the original report and handle it under the agreed policy
```

## Desired user experience and UI

The report stays visible at the top of its work order with its original wording. The available action makes it clear what can happen when the line cannot be found.

## Definition of done

```gherkin
Scenario: Handle an unmatched report
  Given a wrong-line report does not match any line in its order
  When the owner handles it
  Then the action and its outcome are visible against the original report
```
