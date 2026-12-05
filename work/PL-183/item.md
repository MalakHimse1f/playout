# PL-183: Autopilot toolbox: turn tools and skills on or off, add your own, pick a visual-design model

Enhancement

## Desired behavior

Asked by Lane, 2026-12-05 09:30 (concept autopilot, V1 and V2).

An **Advanced** section in Concept settings (and the autopilot mode on the Brief) lists the autopilot's research and design tools and skills from `docs/research/concept-autopilot-tools.md`: each with its name, what it is for, whether it needs a key, and an on/off switch (defaults as the research recommends). **Add your own** takes one of: a skill folder path or git URL, an MCP server command, or an HTTP source URL, plus a name; added ones can be removed. Choices are saved in project settings (`playout.json` `autopilot.tools` on/off by id and `autopilot.custom` list; machine paths go to `local.json` as other paths do) and are what PL-181's run uses.

The visual design worker's agent picker recommends **Claude Opus, high effort or higher** or **Gemini Neon, high or higher**; a GPT model shows a quiet note "GPT models are weaker at visual design". Recommendation only; nothing is blocked.

```gherkin
Scenario: Turn a tool off
  Given the App Store reviews tool is on
  When I turn it off in Advanced and start autopilot
  Then the run does not use that tool
```

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): Advanced sits in the Brief's Concept settings dialog (collapsed) and saves for the whole project; Design a concept keeps the plain settings. A tool you add is on at once and offered to every step (research and drawing). Playout never runs or fetches it: the agent is told to read the skill, use the MCP server if it is connected where it runs, or fetch the URL. Tools that need a key say so; Playout holds no key, and the agent uses one only if it is set where it runs. App Store reviews apply only when the concept's devices include an iPhone or iPad (shown as "iOS only" otherwise). A tool you add whose path or command only this Mac has (or that holds a secret) is kept in local.json, the rest in playout.json. The visual-design picker is a new "Visual design" row in Agents settings (the route autopilot and Visual already use): Opus and Gemini Neon models are tagged "Recommended", and a GPT model (or Codex's own default) shows the note.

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

Concept settings > Advanced (collapsed by default): a list of tools with switches, grouped Research / Design. Below: **Add your own** (kind picker: Skill, MCP server, Web source; a name; a path, command or URL). Agent rows for "Visual design" show a "Recommended" tag on Opus high+ and Gemini Neon high+. See wireframe.html.

## Definition of done

```gherkin
Scenario: Turn a tool off
  Given the App Store reviews tool is on
  When I turn it off in Advanced and start autopilot
  Then the run does not use that tool

Scenario: Add your own skill
  When I add a skill with a folder path and a name
  Then it appears in the list, on, and the next run can use it

Scenario: Model recommendation
  When I choose a GPT model for visual design
  Then I see "GPT models are weaker at visual design" and can still save
```
