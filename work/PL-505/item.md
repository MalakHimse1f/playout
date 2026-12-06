# PL-505: The concept waiting line points people at Redraw decisions, which shows only to the lead and product seats

Bug
Category: UI/UX
Parent: PL-370
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-370 run and review (2026-12-06). When a run waits because the decisions were drawn for earlier concept settings, Agent activity says "Redraw them from Brief, then lay it out again." The Redraw decisions button on Brief shows only to owners in the lead or product seat, so everyone else is pointed at a button they cannot see.

## Desired behavior

A person who cannot redraw the decisions is told who can, or what they can do instead, rather than being pointed at a button they do not have.

## Definition of done

```gherkin
Scenario: A person without Redraw decisions is not pointed at it
  Given a run waits because the decisions were drawn for earlier concept settings
  And the person is not in the lead or product seat
  When they read the run's line in Agent activity
  Then it does not tell them to redraw the decisions from Brief
  And it says who can redraw them
```
