# PL-031: Decide how to handle wrong-line reports whose line moved

Enhancement

## Desired behavior

Decided 2026-12-04 by the orchestrator for Lane (overnight run; Lane may change it): An unmatched report stays a record the owner keeps or dismisses with a reason. It cannot be pointed at another line. Re-pointing can be added later without changing stored reports.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): The report stays at the top of its work order with its original wording and a note that it cannot be moved to another line. It has two actions, each asking for a reason: "Keep as a record" and "Dismiss". Both are stored as the existing `rejected` answer marked `unmatched: true`, with `kept: true` for a kept one, so it stops waiting for a person. An unreadable report (no line or what happened) is answered the same way and shows why it cannot be read. The answered report stays at the top of the order, greyed, with "Kept by" or "Dismissed by", when and the reason.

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
