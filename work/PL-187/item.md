# PL-187: Turn a concept's spec into a backlog

Enhancement

## Desired behavior

Asked by Lane, 2026-12-05 09:30 (concept autopilot, V1 and V2).

When the person is happy with a concept (screens or prototype), **Make a backlog** turns that concept's spec into backlog items in the project's backlog format (`docs/REPOSITORY-FORMAT.md`, `BACKLOG.md` plus `work/<ID>/` folders), one item per buildable slice, each pointing at the screens and `data-el` elements it covers with Gherkin scenarios taken from the spec. Shows a preview of the items before writing; writes only on confirm; never commits.

```gherkin
Scenario: Preview then write
  Given a concept with a spec
  When I press Make a backlog
  Then I see the proposed items before anything is written
  And when I confirm, each item has a row and a folder with scenarios from the spec
```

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


## Desired user experience and UI

Concept tab: **Make a backlog** button. Opens a sheet listing proposed items (title, type, screens covered) with checkboxes; Write backlog writes them and links to the Backlog step. See wireframe.html.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): the button sits on the concepts canvas's tab bar beside Research and Answered for you, for the owner only, and acts on the concept shown. Every proposed item is an Enhancement in its full form (item.md with scenarios under Desired behavior and Definition of done, and a wireframe.html showing the covered screens as drawn with their data-el elements outlined), Queued, so it can start without being filled out. The proposal lives in the job (kept in memory; a server restart forgets it, and Make a backlog runs again). "Links to the Backlog step" is the toast's Open the backlog, which opens the project page's Backlog list where BACKLOG.md rows show; the feature's own Backlog step holds work orders, not BACKLOG.md rows. Before anything is written, each item.md is checked against the format with Playout's own readers (missingForm, its sections in order, every scenario read back from one gherkin block), and agent text cannot add a heading or a code fence. Playout never runs the project's own check (it runs only the commands the owner set in settings.checks); the owner can run theirs. A proposal is written once; pressing Write backlog again is refused. The agent's route is the project's plan route.

## Definition of done

```gherkin
Scenario: Preview then write
  Given a concept with a spec
  When I press Make a backlog
  Then I see the proposed items before anything is written
  And when I confirm, each item has a row and a folder with scenarios from the spec

Scenario: Nothing written on cancel
  When I cancel the preview
  Then the backlog is unchanged
```
