# PL-184: Ask to change a concept and watch it rework live

Enhancement

## Desired behavior

Asked by Lane, 2026-12-05 09:30 (concept autopilot, V1 and V2).

On the concepts canvas, Ask (the existing Ask panel, `src/web/js/ask.js`) can change the concept, not only answer about it: "make the balance bigger", "add a weekly view". The agent reworks that concept's screens and spec; each element being changed shows a quiet "working on this" state on the canvas (dashed outline and a small label) while it works, and the screens reload in place when the change lands, bumping the concept's `revision`. Other concepts are untouched. The person can keep browsing while it works. A change that fails leaves the concept as it was and says so.

```gherkin
Scenario: Change a concept from Ask
  Given the concepts canvas on concept "Runway"
  When I ask "make today's balance bigger"
  Then the "balance-today" element shows it is being worked on
  And when the change lands the screen reloads with the bigger balance and the spec says so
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

Ask panel opens over the canvas on the current concept. After sending a change: the affected elements show a dashed outline and a small "working…" tag; the spec entries for them dim. When done the screen reloads with a brief settle and a toast "Concept updated" with Undo. See wireframe.html.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): the elements a change marks are known before the agent starts, with no extra agent call: the element picked on the canvas, plus every data-el id whose words all appear in the request ("make today's balance bigger" marks balance-today). When neither names one, every screen of the concept shows "working…". On the concepts canvas Ask opens in "Change it" mode, with "Ask a question" one click away. Undo keeps one level: `concepts/<n>/previous/` holds the revision before the last change, and Undo restores its files (revision included).

## Definition of done

```gherkin
Scenario: Change a concept from Ask
  Given the concepts canvas on concept "Runway"
  When I ask "make today's balance bigger"
  Then the "balance-today" element shows it is being worked on
  And when the change lands the screen reloads with the bigger balance and the spec says so

Scenario: Other concepts untouched
  Given three concepts
  When I change concept 1 from Ask
  Then concepts 2 and 3 keep their revision

Scenario: Failed change
  Given a change that fails
  Then the concept stays as it was and Playout says the change did not apply
```
