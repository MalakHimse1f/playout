# PL-131: Skipped-step requests carry into the next slice

Bug
Category: Serious bugs
Parent: PL-081
Serves: Better tools
Changes: flow next round

## Current behavior

Requests to skip a playbook step (`record.departures`) granted in one slice still apply after Start next round. Found by the PL-081 run and review, 2026-12-05.

## Desired behavior

Skip requests apply only to the slice they were granted for, as allowance exceptions do since PL-081.

## Definition of done

```gherkin
Scenario: Skip request in slice 1
  Given slice 1 had a granted request to skip a playbook step
  When the user starts the next round
  Then slice 2 runs that step unless a new request is granted
```
