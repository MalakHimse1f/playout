# PL-181: Hand a concept to the agent: autopilot research and concepts

Enhancement

## Desired behavior

Asked by Lane, 2026-12-05 09:30 (concept autopilot, V1 and V2).

When a person designs a concept (Projects > Design a concept, or Concept settings on a concept's Brief), they can choose **Let the agent run it** instead of guiding each step. Pressing **Start autopilot** on the Brief hands the reins to the agent: one orchestrator run that does everything below on its own and shows what it is doing on screen until it is done.

1. Research: competing apps, their problems and user complaints (app store reviews, Reddit, forums), wedges, gaps and unique approaches, and the table-stakes feature set. Uses the tools in the autopilot toolbox (default set from `docs/research/concept-autopilot-tools.md`; the toggles come in PL-183). Written to `research.md` with sources.
2. Skills that would ask the person questions are answered by the orchestrator itself from the brief and the research; every such answer is recorded in `run.json` `assumptions` and shown to the person.
3. Concepts: the orchestrator decides 1 to 3 concepts (fewer when the brief is narrow), each with a distinct wedge and a visual direction, and checks they are not near-duplicates before any are drawn.
4. Drawing: one worker per concept runs in parallel and writes its screens and spec. The orchestrator alone decides names, wedges and directions so concepts stay unique.

Progress: while it runs, the Brief canvas shows a quiet live list of what is happening now ("Reading App Store reviews for YNAB", "Drawing concept 2: Runway"), one line per active worker, with finished steps ticked. No chat transcript. The person can stop it. On finish it opens the concepts canvas (PL-182); until PL-182 lands, a plain list of concepts with links to their files is enough.

Runs use the project's discovery agents and Playout's existing runner adapters; no new provider code. Tests use a fake agent (no paid runs).

The autopilot folder (shared by PL-181 to PL-187; PL-181 adds it to `docs/REPOSITORY-FORMAT.md` section 5 as canonical, except `run.json`'s `now` list which is live state):

```
.playout/features/<id>/autopilot/
  run.json        { state: "running" | "done" | "failed" | "stopped", started, finished,
                    tools: [tool ids used], now: [{ worker, label, since }],
                    steps: [{ id, label, state, worker }], assumptions: [{ question, answer, why }] }
  research.md     competitors, top complaints with sources, wedges, gaps, table stakes
  concepts/<n>/   n = 1..3, one folder per concept
    concept.json  { id, name, pitch, wedge, direction: { name, tokens }, screens: [{ id, title, file }], revision }
    screens/<screen-id>.html   one self-contained screen at the first device's size, built with the direction's
                               tokens; every element a person could point at carries data-el="<element-id>"
    spec.md       one section per screen; every data-el id on that screen is described (content, states, data,
                  what tapping it does), so a person or agent can build exactly what is shown
    app/index.html             the functional web prototype (PL-185 onward), self-contained
```

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): the orchestrator answers skill questions itself and records them as assumptions, rather than pausing to ask the person, because Lane asked to hand over the reins.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): the choice is stored as `autopilot: true` in the concept settings (left out for Guide each step), so the Brief, Concept settings and Design a concept share it. Research is one worker on the brief's first research agent; the orchestrator and the drawing workers use the `visual` route until PL-183 adds a visual-design model. Concepts count as near-duplicates when their names or direction names match or their wedges share 60% or more of their words. Starting autopilot again replaces the last run's concepts.

```gherkin
Scenario: Hand the concept to the agent
  Given a concept with a brief
  When I choose "Let the agent run it" and press Start autopilot
  Then the Brief shows what the agent is doing now, one line per active worker
  And when it finishes there are between 1 and 3 concepts with screens and a spec each
```

## Desired user experience and UI

Brief card for a concept gains a mode choice above the Run button: **Guide each step** (today) or **Let the agent run it**. With the second, the primary button reads **Start autopilot**. While running, the canvas beside the Brief shows a live list: a header "Autopilot is working", then one line per active worker with a small spinner, finished steps ticked and dimmed, and a Stop button. Assumptions the agent made appear in a small "Answered for you" list the person can read. See wireframe.html.

## Definition of done

```gherkin
Scenario: Start autopilot
  Given a concept with a brief and research tools available
  When I choose "Let the agent run it" and press Start autopilot
  Then Playout shows "Autopilot is working" with one line per active step

Scenario: Concepts stay distinct
  Given the orchestrator proposes three concepts with the same wedge
  When it checks them before drawing
  Then it keeps only distinct ones and draws between 1 and 3

Scenario: Parallel drawing
  Given the orchestrator decided two concepts
  When drawing starts
  Then both concepts are drawn at the same time, each by its own worker

Scenario: The agent answers skill questions
  Given a research skill asks "Who is the target user?"
  When autopilot runs
  Then the orchestrator answers from the brief and research
  And the answer is listed under "Answered for you"

Scenario: Stop
  Given autopilot is running
  When I press Stop
  Then the run stops, its workers are stopped, and the work so far is kept

Scenario: Files
  When autopilot finishes
  Then the feature has autopilot/run.json, research.md and one concepts/<n>/ folder per concept with concept.json, screens and spec.md
```
