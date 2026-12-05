# PL-186: Ask to change the working prototype, locked while it changes

Enhancement

## Desired behavior

Asked by Lane, 2026-12-05 09:30 (concept autopilot, V1 and V2).

With a concept's prototype open, Ask can change it the same way as PL-184. While the agent works, the prototype is covered by a calm "Working on this change" state that blocks taps (so the person does not play with a version about to be replaced), with the affected elements outlined where known. When the change lands the prototype reloads, unlocks, and the spec and screens are updated to match. A failed change unlocks the old prototype and says so.

```gherkin
Scenario: Locked while it changes
  Given the prototype is open
  When I ask for a change
  Then the prototype shows "Working on this change" and does not respond to taps
  And when the change lands it reloads and responds again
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

Over the device frame: a translucent white layer, a small spinner and "Working on this change", affected elements outlined beneath. Ask panel shows the request. On landing: reload, layer fades out, toast "Prototype updated". See wireframe.html.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): a change to a concept that has a working prototype always updates the prototype too, in the same one agent run as the screens and spec, whichever view (Screens or Prototype) is open, so the three never drift apart (this also closes the stale prototype part of PL-204). The cost is time: such a change returns the whole app as well (about 50 s to 2.5 min with Opus high, against well under a minute for screens alone). The app is checked as Make it work checks it, against the new screens (every data-el they draw is in it). The lock shows only over the prototype; on the Screens view the PL-184 working marks show as before. The toast says "Prototype updated" when the prototype is on screen, "Concept updated" otherwise. A concept whose app/ is a link is refused before any agent runs. Undo puts app/ back only when the change rewrote it, so a prototype Make it work built after the change stays.

## Definition of done

```gherkin
Scenario: Locked while it changes
  Given the prototype is open
  When I ask for a change
  Then the prototype shows "Working on this change" and does not respond to taps
  And when the change lands it reloads and responds again

Scenario: Spec follows
  Given a prototype change that adds a weekly view
  When it lands
  Then the spec describes the weekly view
```
