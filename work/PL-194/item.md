# PL-194: Autopilot mode still shows the guided run's agents and an open Brief

Bug

## Current behavior

With "Let the agent run it" chosen, the Brief still lists the guided run's Next run agents (Brief preparation, Research, Find the facts), which do not apply, and the Brief stays open while autopilot runs, though the PL-181 wireframe shows it collapsed beside the live list. The right pane's "How a run works" list shows the Visual step as lowercase "visual" with no description. Found by the PL-181 run and review, 2026-12-05.

## Desired behavior

In autopilot mode the Brief shows the autopilot's agents, collapses while the run goes, and the step list names Visual properly.

## Definition of done

```gherkin
Scenario: Autopilot agents
  Given a concept set to "Let the agent run it"
  When I open its Brief
  Then the agent list shows the autopilot's research and drawing agents
  And not Brief preparation or Find the facts
```
