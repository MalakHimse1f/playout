# PL-212: The refactor board is too busy: make it simple to read at a glance

Enhancement

## Desired behavior

Lane, 2026-12-05, on a real onboarding run (8 apps, 36 screens, 19 findings, about 30 arrows): "the arrows and stickies are just WAY too complicated. There's way too much happening there. We'll have to steer the agents a bit better [to] ensure it's simple and easy to understand." Also: "we don't need a key telling people what they are. People get it."

The board drops the Sticky/Arrow key. The research agent is steered to a small, plain board: a few findings that matter most, each sitting next to the screens it is about, worded as one short idea, and an arrow only where position alone cannot show the link. Apps line up by step so the comparison reads by position. Exact limits and structure come from the scouts' docs (docs/research/simple-board-skills.md and docs/research/simple-board-clarity.md); Playout enforces the limits when it reads board.json, so an over-full board is trimmed or sent back rather than drawn.

```gherkin
Scenario: A simple board from a real run
  Given a refactor of a six-screen onboarding compared with eight apps
  When the research finishes and the board opens
  Then no key for stickies and arrows is shown
  And every finding sticky sits beside the screens it is about
  And arrows stay within the limit the research set, with none crossing a group
```

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): the limits are 6 steps, 3 reference apps in the overview, 3 findings and one arrow per finding (none by default, never to the finding's own cell). A finding is at most 12 words, not 24: it sits in its evidence cell, so it no longer has to name its examples, and at Fit its words are drawn at about 11 px, where one short idea is what can be read. They live in `BOARD_LIMITS` (src/core/refactor.js), are sent to the compare agent with its guidance, and are kept by one function used both when the run writes board.json and when Playout reads it.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): an over-full comparison is sent back to the compare agent once with the problems listed ("keep the 3 findings that matter most", "at most 12 words"); whatever is still over is trimmed: the first findings are kept (the agent orders them most important first), longer text is cut at 12 words with an ellipsis, and a finding on an app past the overview is left out.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): board.json is now `question`, `takeaway`, `steps`, `rows` (each with its whole flow as `screens`), `cells` (row, step, screen) and `findings` (row, step, text); docs/REPOSITORY-FORMAT.md section 5 has it. Apps past the first three stay in the file, marked as more and shown on request. A board in the old groups/cards shape is read as a matrix whose steps are the person's screens in order; its "breaks convention" stickies become findings on the screens their arrows pointed at, and pattern stickies are left out. No step is guessed for old boards: screens line up by order, and the board says so.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): examples are direct competitors of the product, from at least two sources (moved here from PL-214's first point). The capture agent, which reads the code, now names the product and its category; the examples agent gets it and is told to pick same-category consumer apps, and Playout sends a reply drawn from one source back for repair.

## Desired user experience and UI

The board opens with the person's screens as the first row and each app below it, screens aligned by step in columns. Findings are short gray stickies beside the screen they concern; "breaks convention" ones sit on the person's own screens. Few or no arrows. No legend. See wireframe.html.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): the header is the question and the takeaway; under it the matrix opens at Fit when findings are still at least 11 px there, else as wide as reads, scrolled to the first finding (a phone). In the matrix a tall phone screen shows its top (at most 0.75 of its width high) so four rows fit a desk screen at a readable size; clicking a screen opens it whole with its finding and source. "Whole flow (n)" on a row opens the app's screens in order inside the row, and "n more apps" shows the apps past the overview. What an app does differently shows over its opened flow, not as a sticky. Findings are numbered 1 to 3 by importance; the number is the only mark on them.

## Definition of done

```gherkin
Scenario: No legend
  Given a refactor board with stickies and arrows
  When I open it
  Then no key explaining stickies or arrows is shown

Scenario: Over-full board is trimmed
  Given the research agent returns more findings or arrows than the limits allow
  When Playout reads board.json
  Then the run asks the agent once to cut it down, and otherwise draws only the allowed number, most important first

Scenario: Real run is easy to read
  Given the Pennywise-style onboarding brief run end to end with real agents
  When the board opens at Fit
  Then a person can name the top three findings without following an arrow
```

```gherkin
Scenario: Direct competitors (from PL-214)
  Given a refactor of a personal-finance onboarding without Mobbin
  When the research picks examples
  Then most example apps are consumer personal-finance apps
  And the examples come from at least two sources
```
