# PL-524: Agent-start events can be trimmed, so a page rebuilding a long job can name an older agent

Bug
Category: Minor bugs
Parent: PL-239
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-239 run and review (2026-12-06). Agent-start events are not protected from the 500-event trim, so a page rebuilding a long job from its events can fall back to an older agent until the job's runsOn is applied.

## Desired behavior

The latest agent-start event of a job survives the trim, so a page rebuilding the job from its events names the agent started most recently.

## Definition of done

```gherkin
Scenario: A long job keeps its latest agent after the trim
  Given a job started claude opus after more than 500 other events
  When a page rebuilds the job from its events
  Then Agent activity names claude opus
```
