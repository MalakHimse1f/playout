# PL-027: Offer deeper estimates based on repository evidence

Enhancement

## Desired behavior

```gherkin
Scenario: Ask for a deeper estimate
  Given a project with code has a first estimate
  When the user opts into a deeper estimate for a chosen agent count
  Then Playout uses repository evidence to estimate time and cost for that count
```

## Desired user experience and UI

The deeper pass is optional and lets the user specify the agent count. The project keeps the estimate with its actuals when they become available.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the deeper estimate sits in Scope's right pane under the first estimate, only for projects with a code folder and only before hand-off (after it the last estimate stays to read). One agent, routed like `plan` (`routing.deeper` overrides it), reads the code and replies with total agent time and wall-clock minutes for the chosen count (1 to 8, starting at the playbook's `inflight`), total tokens, a basis and the files it read; Playout checks each file is in the code folders and has the agent fix or drop any other. "Cost" is tokens, as in the first estimate; the actual side also shows dollars beside known tokens when the provider reported them. The project's estimates are a "Deeper estimates" table in Settings, Allowance and sizing, under "Estimate against actual": agent count, estimated agent time and tokens with "with N agents ≈ X" wall-clock beneath, and the slice's actual agent time and cost once it has usage. Agent time is compared with agent time because nothing measures wall-clock for a slice.

## Definition of done

```gherkin
Scenario: Compare estimate and actuals
  Given a project has a deeper estimate and recorded usage from a completed slice
  When the user opens the project’s estimates
  Then the estimate and actual time and cost are available for that project
```
