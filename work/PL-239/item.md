# PL-239: Agent activity can name the wrong agent for a job with no stage line

Bug
Category: Moderate bugs
Parent: PL-229
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-229 review (2026-12-05). When a job prints no stage line, its Agent activity row names an agent guessed from the project's routing settings. For a build or review the agent that actually runs can differ, so the row can state the wrong agent.

## Desired behavior

A row names the agent the job actually started with, taken from the job itself; if that is unknown it names none rather than a guess.

## Definition of done

```gherkin
Scenario: The row names the agent that runs
  Given a build started with an agent different from the routing default
  When I open Agent activity before its first stage line
  Then its row names the agent the build started with
```
