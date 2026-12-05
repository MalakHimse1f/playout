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

## Desired user experience and UI

The board opens with the person's screens as the first row and each app below it, screens aligned by step in columns. Findings are short gray stickies beside the screen they concern; "breaks convention" ones sit on the person's own screens. Few or no arrows. No legend. See wireframe.html.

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
