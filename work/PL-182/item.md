# PL-182: Concepts canvas with a tab per concept and specs tied to what is shown

Enhancement

## Desired behavior

Asked by Lane, 2026-12-05 09:30 (concept autopilot, V1 and V2).

When autopilot has concepts, the feature opens a concepts canvas: one tab per concept (no tab bar when there is only one). Each tab shows the concept's name, pitch and wedge, its visual direction (name and a few token swatches), and its screens in device frames on the canvas, laid out left to right in flow order. Beside the canvas, the spec for what is shown: selecting an element on a screen (any `data-el`) highlights its spec entry, and hovering a spec entry outlines the element. The spec is exactly what the screens show, so a person or agent can build it as seen. Screens render in sandboxed iframes from the files on disk; nothing runs scripts from them in Playout's page. Research and "Answered for you" are one click away (a Research link opens `research.md` rendered).

Build against fixtures that follow the contract below; PL-181 is being built in parallel and writes the same files.

```gherkin
Scenario: One tab per concept
  Given autopilot produced three concepts
  When I open the concepts canvas
  Then I see three tabs, each showing that concept's screens in device frames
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

Top: tabs (Concept 1 · Runway, Concept 2 · Daybook…). Left 70%: canvas with device-framed screens in a row, pannable like Layout. Right 30%: spec panel for the selected screen, element entries listed in order; selected element highlighted on both sides. Header line: pitch and wedge, direction name with 4 swatches, Research link. See wireframe.html.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): the canvas is its own page at `/p/<project>/f/<feature>/concepts` (`conceptsPath()` in `src/web/js/concepts/canvas.js`, the link PL-181 opens on finish), not a playbook step, so it needs no playbook change and stays out of the Brief's run flow. spec.md marks each element entry inside a screen's `##` section as a `### <data-el>` heading or a top-level list item starting with the id in backticks or bold; PL-181's drawing workers should write it that way. A screen's own scripts never run: it is served in an opaque origin with only Playout's picker script (by nonce) and no network, so screens are static pictures and `app/index.html` (PL-185) stays the place for behavior.

## Definition of done

```gherkin
Scenario: One tab per concept
  Given autopilot produced three concepts
  When I open the concepts canvas
  Then I see three tabs, each showing that concept's screens in device frames

Scenario: Single concept
  Given autopilot produced one concept
  When I open the concepts canvas
  Then there is no tab bar

Scenario: Spec tied to the screen
  Given a concept screen with an element "balance-today"
  When I select that element on the screen
  Then the spec panel scrolls to and highlights the "balance-today" entry

Scenario: Screens are sandboxed
  Given a screen file contains a script
  When the canvas shows it
  Then the script cannot reach Playout's page or API
```
