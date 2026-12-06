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

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a job that starts several agents (a build's lead, then its builders; a run's stages; autopilot's workers) names the one it started last, which is the one at work now, in the server's list and in the open feature's job alike. The job learns it where every job agent starts (jobDeps in src/server/http.js) and keeps it as `runsOn`; a job that starts no agent, such as a profile scan, names none. Kept over "the agent the job started with" (review, 2026-12-06): before a build's first stage line the two are the same agent, so the scenario holds either way, and once a lead hands over to its builders the lead has finished, so naming it would say the wrong agent is at work. A stage that ends while another agent still works does not take the name back in the open feature's job.

## Definition of done

```gherkin
Scenario: The row names the agent that runs
  Given a build started with an agent different from the routing default
  When I open Agent activity before its first stage line
  Then its row names the agent the build started with
```
