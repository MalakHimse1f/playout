# PL-401: An autopilot run that can't put its earlier concepts back hides them until the next start

Bug
Category: Moderate bugs
Parent: PL-209
Serves: Better tools
Changes: flow autopilot

## Current behavior

Found by the PL-209 run and review (2026-12-06). If an autopilot run can't put its `.replaced/` back as `concepts/`, no concepts show until the next start, while the run's message says "the earlier ones are kept".

## Desired behavior

The run retries putting them back, and if it can't, its message says the earlier concepts will come back on the next start.

## Definition of done

```gherkin
Scenario: Put back fails
  Given an autopilot run failed and can't rename .replaced back to concepts
  When the run ends
  Then its message says when the earlier concepts will show again
```
