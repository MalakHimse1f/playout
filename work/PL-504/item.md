# PL-504: A waiting run's Open link in Agent activity goes to the feature, not the step where people can act

Bug
Category: Minor bugs
Parent: PL-370
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-370 run and review (2026-12-06). A run that waits for people shows an Open link in Agent activity. The link goes to the feature's root, not to the step where the person can act: Decide for the facts or decisions, or Brief for a concept whose decisions were drawn for earlier settings.

## Desired behavior

The Open link of a waiting run goes to the step its waiting line names: Decide when the facts or decisions wait, Brief when a concept waits.

## Definition of done

```gherkin
Scenario: Open goes to the step where people can act
  Given a run waits because the facts need a confirmed answer
  When the person clicks Open on its row in Agent activity
  Then the feature opens on the Decide step
```
