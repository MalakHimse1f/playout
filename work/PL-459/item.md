# PL-459: A visitor refused while a step runs is told to stop it, which only its starter can do

Bug
Category: UI/UX
Parent: PL-397
Serves: Better tools
Changes: Ask/concept log

## Current behavior

Found by the PL-397 run and review (2026-12-06). A visitor whose Ask or Draft is refused because a step is running on the feature is told "Wait for it to finish, or stop it, then try again." Visitors can only stop jobs they started, so for a job the owner started the advice cannot be followed.

## Desired behavior

The refusal offers "or stop it" only to someone who can stop the running job. Anyone else is told to wait for it to finish.

## Definition of done

```gherkin
Scenario: Visitor refused during the owner's change
  Given the owner's change to concept 1 is running
  When a visitor asks for a change from Ask
  Then the refusal says to wait for the change to finish
  And it does not say to stop it
```
