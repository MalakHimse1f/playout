# PL-280: Every skip request stores the scope slice-1

Bug
Category: Minor bugs
Parent: PL-131
Serves: Better tools
Changes: flow playbook requests

## Current behavior

Found by the PL-131 review (2026-12-05). The request dialog always sends `scope: 'slice-1'`, so every skip request stores a misleading scope id. The spec no longer shows it since PL-131, but backlog.json's `playbook_departures` field still does.

## Desired behavior

A request stores no scope id, or the true slice, and backlog.json shows the slice number the request was granted for.

## Definition of done

```gherkin
Scenario: A request in slice 2
  Given the owner asks to skip Layout in slice 2
  When backlog.json is written
  Then its playbook_departures entry names slice 2
  And it does not say slice-1
```
