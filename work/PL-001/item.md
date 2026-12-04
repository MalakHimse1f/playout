# PL-001: Facts retry can rerun discovery or leave stale exports

Bug

## Current behavior

A quick retry from Brief can read an older record and rerun discovery. If a Facts rerun fails with earlier Facts still saved, Brief hides the focused retry. Decide’s Find the facts can leave exports behind the record.

## Desired behavior

Keep a Facts retry focused on Facts, preserve earlier results for reading, and refresh exports after a successful Facts run from either step.

## Definition of done

```gherkin
Scenario: Immediate retry
  Given Ground and Research have been saved and Facts has just stopped
  When the user retries immediately from Brief
  Then only Facts runs, using the saved discovery results

Scenario: Retry with earlier results
  Given a Facts rerun failed and earlier Facts exist
  When the user returns to Brief
  Then the earlier Facts remain readable and the latest failure can be retried as Facts only

Scenario: Find Facts from Decide
  Given Research is complete and Facts is missing
  When Find the facts succeeds in Decide
  Then the exported record and spec reflect the saved Facts
```
