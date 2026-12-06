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

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): a request to skip a step keeps the slice it was asked in (`slice`), as an allowance exception does. One kept before this change counts for the slice that was open when it was asked; when that cannot be told (a round kept no start time), for none. Every reader, server and web, reads the current slice's requests through one helper in src/core/record.js (`sliceDepartures`, with `approvedDepartures` for the granted ones). Earlier slices' requests stay on the record as history and are never deleted.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): a request still waiting when the next round starts cannot be approved in the new slice; it is refused with "This request was for slice 1. Ask again for slice 2." A new request has to be made, so nobody approves a reason written for an earlier slice.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): the hand-off panel shows cards only for the current slice's requests. Earlier slices' granted skips are named in one quiet line under them ("Slice 1 skipped Layout. A request holds only for the slice it was granted for: slice 2 runs the step again unless a new request is approved."), so it is clear why the step is back without one card per old request piling up each round. Earlier requests that were turned down or left waiting are not shown.

## Definition of done

```gherkin
Scenario: Skip request in slice 1
  Given slice 1 had a granted request to skip a playbook step
  When the user starts the next round
  Then slice 2 runs that step unless a new request is granted
```
