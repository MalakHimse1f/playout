# PL-185: Turn a concept into a working prototype on the canvas

Enhancement

## Desired behavior

Asked by Lane, 2026-12-05 09:30 (concept autopilot, V1 and V2).

Each concept on the concepts canvas has **Make it work**: an agent turns the concept's screens and spec into a functional web app (`concepts/<n>/app/index.html`, self-contained) that runs inside Playout on the canvas in a device frame, sandboxed, so the person can tap through it with real state (add a planned purchase and see the future balance change). The same agent recommendation as visual design applies (Claude Opus high+ or Gemini Neon high+). Progress shows like autopilot's live list. A **Screens / Prototype** switch on the concept's tab moves between the drawn screens and the working app. The prototype carries the same `data-el` ids as the screens so the spec stays tied to it.

```gherkin
Scenario: Make it work
  Given a concept with screens and a spec
  When I press Make it work
  Then Playout shows progress until the prototype is ready
  And the concept tab shows the running prototype in a device frame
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

Concept tab header gains **Make it work** (primary once screens exist). While building: live progress lines. After: a Screens | Prototype switch; Prototype shows the running app in a device frame with a Reload control. See wireframe.html.

## Definition of done

```gherkin
Scenario: Make it work
  Given a concept with screens and a spec
  When I press Make it work
  Then Playout shows progress until the prototype is ready
  And the concept tab shows the running prototype in a device frame

Scenario: Sandboxed
  Given the prototype runs on the canvas
  Then it cannot read Playout's cookies, page or API

Scenario: Switch views
  Given a concept with a prototype
  When I switch to Screens
  Then I see the drawn screens and their spec again
```
