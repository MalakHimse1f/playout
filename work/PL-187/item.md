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
