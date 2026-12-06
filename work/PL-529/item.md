# PL-529: The Backlog step starts an agent proposal that costs tokens as soon as it opens, with no Propose items press

Bug
Category: UI/UX
Parent: PL-528
Serves: Better tools
Changes: Backlog/item list

## Current behavior

Found by the PL-528 run and review (2026-12-06). Opening a feature's Backlog step starts the agent decomposition right away, so every visit that finds no proposal spends tokens on an agent run, even when the owner only wanted to look at the step.

## Desired behavior

The Backlog step opens without starting a run and offers a "Propose items" button. The agent proposal starts only when the owner presses it; a proposal that already exists shows as before.

## Definition of done

```gherkin
Scenario: Opening the Backlog step starts no agent run
  Given a feature with a spec and wireframes and no backlog proposal
  When the owner opens its Backlog step
  Then no agent run starts
  And the step offers "Propose items"
  When the owner presses "Propose items"
  Then the agent proposal starts
```
