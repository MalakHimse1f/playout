# PL-523: Between a new stage's route line and its agent starting, Agent activity still names the previous agent

Bug
Category: Minor bugs
Parent: PL-239
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-239 run and review (2026-12-06). Between a new stage's route line and its agent actually starting (in a build, including the time spent reading the folders), the row still says "Working with" the previous agent. Stage-start events are sent as status, so the panel's stage-start branch never runs on real jobs.

## Desired behavior

Once a new stage starts, the row stops naming the previous stage's agent until the new stage's agent starts.

## Definition of done

```gherkin
Scenario: A new stage does not keep the previous agent's name
  Given a job's first stage ran with claude haiku
  When the next stage starts and its agent has not started yet
  Then the Agent activity row does not say "Working with claude haiku"
```
