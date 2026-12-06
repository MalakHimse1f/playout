# PL-492: With several autopilot agents at work, only the latest agent's line shows anywhere

Bug
Category: UI/UX
Parent: PL-237
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-237 run and review (2026-12-06). With two or more autopilot agents working in parallel, the autopilot row in Agent activity shows "N agents at work" and only the latest agent's line. The other agents' lines, such as "Reading App Store reviews for YNAB", and the steps still running are shown nowhere, since PL-237 removed the Brief card's live list.

## Desired behavior

The autopilot row in Agent activity lists every agent at work with its own line, so each running step can be seen in one place.

## Definition of done

```gherkin
Scenario: Every parallel agent's line shows
  Given autopilot has two agents at work
  And one is "Reading App Store reviews for YNAB"
  When the person opens Agent activity
  Then the autopilot row shows both agents' lines
```
