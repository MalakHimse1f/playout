# PL-399: Two Playouts on one project can settle each other's live swaps and runs

Bug
Category: Moderate bugs
Parent: PL-209
Serves: Better tools
Changes: flow concept change swap

## Current behavior

Found by the PL-209 run and review (2026-12-06). Recovery at start (PL-209) is guarded only by the check for a Playout already on the same port; there is no lock between processes. A second Playout on another port (or port 0) for the same project would delete a live autopilot run's `.drawing/` and could settle a swap the first one is in the middle of.

## Desired behavior

Recovery and swaps take a per-project lock that a second Playout respects, and recovery skips anything a live process holds.

## Definition of done

```gherkin
Scenario: Second Playout during a run
  Given an autopilot run is drawing in Playout A
  When Playout B starts on another port for the same project
  Then B leaves A's .drawing folder alone
```
