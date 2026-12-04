# PL-031: Decide how to handle wrong-line reports whose line moved

Enhancement

## Desired behavior

Decision needed: Should a reviewer be able to point an unmatched report at another line, or should it remain a record they can only keep with a reason?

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
Scenario: Handle an unmatched report,a wrong-line report does not match any line in its order,the owner handles it,the action and its outcome are visible against the original report
  Given undefined
  When undefined
  Then undefined
```
