# PL-208: Autopilot QA: thin research, lost concepts on re-run, wrong default agent and an extra click

Bug

## Current behavior

A real end-to-end QA run of concept autopilot on the Windows desktop, 2026-12-05 (finance brief run to completion, again with Stop mid-draw, and a habit-tracker brief; screenshots QA-autopilot-1..5 in the afternoon report) scored research 2/5, distinctness 4, screen quality 4, spec accuracy 4, reliability 3. Defects, most severe first:

- High: Run autopilot again deletes the earlier concepts when drawing starts, with no warning; stopping or failing mid-draw leaves none ("Autopilot has not drawn any concepts").
- High: Research skips its main job: about 2 searches in 25s, no first-hand complaints, the App Store reviews tool unused (run 1) or empty and not retried (habit run). Research is one worker with one coarse progress line (was PL-193).
- Medium: Visual design defaults to Sonnet at Medium, not the recommended Opus at High; the new-concept form neither shows nor sets it; the Brief's Next run panel lists guide-mode stages instead of autopilot's agents (was PL-194, which also noted the Brief stays open while autopilot runs and the step rail's lowercase "visual").
- Medium: the Advanced toolbox is missing from the Design a concept form.
- Medium: Start on the new-concept form with "Let the agent run it" only creates the feature; Start autopilot must be pressed again.
- Medium: after Stop, the live list keeps "Autopilot is working" for about 20s after run.json says stopped, with no sign Stop was received.
- Low: "Research the market and competitors" is off by default in autopilot mode, so autopilot researches from memory; the live list renders below the fold after Start; the run pill shows "scout 2 of 2" / "draw 4 of 4" jargon and the stopped message is cut off; the spec pane keeps the previous concept's scroll on tab switch; the device status bar is dark on dark concepts; concept tabs have no deep link; the autopilot hint shows in guide mode; the Brief says "every option is chosen by a person" during autopilot; drawn screens clip content at 874px with no scroll; icons are blank and undescribed in specs; a few visible texts lack data-el.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): the whole-app rule (6 to 14 screens, typically 8 to 12) is checked at Moderate and Deep depth, the default; Shallow depth keeps its "shortest journey" of 3 to 5 screens, because a person who picks Shallow asked for less.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): each concept's entry screen is drawn first by one worker, alone, so it can be the style reference; the rest are split into parts of at most 4 screens drawn at once, each part given the concept, its direction tokens and the entry screen's HTML. A part that fails leaves the concept with the screens that were drawn.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): a run draws into `autopilot/.drawing/` and swaps it in as `concepts/` only when it finishes. A stopped run keeps the earlier concepts; when there were none, it keeps the concepts it finished. Stop ends the run (and run.json) at once; the agents it started are told to stop and nothing they return afterwards is written.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): research is three workers under the orchestrator, each an agent with web tools: competitors (the `scout` stage, which also asks the questions), App Store reviews (iOS only, from the toolbox's App Store tool) and community posts (from the toolbox's web search tool). research.md is joined by Playout, not by another agent call: the competitors' sections, then `## First-hand complaints` with a section per competitor, saying plainly when none were found. A reviews or community worker that returns no complaints, or fails, is tried once more with its fallbacks spelled out. Live lines come from the agents' own tool calls ("Reading App Store reviews for YNAB").

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): the recommended visual agent (Claude Opus, high) applies to a concept whenever the project's playout.json names no visual design agent and Claude Code is available; the new-concept form shows it, and picking another there writes `routing.visual` to playout.json, so the choice is the project's, as on the Agents settings page. Claude Code runs with CLAUDE_CODE_MAX_OUTPUT_TOKENS=64000 unless set, and Make it work gets 45 minutes, so a whole-app prototype fits in one reply.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): the stricter drawing checks (every visible text inside a data-el; every icon named with aria-label, every img with alt) apply to autopilot's drawing workers; Ask's changes keep the checks they had. Whether a screen scrolls is asked of the spec in the guidance, not checked. The prototype is checked for a `data-screen="<id>"` per drawn screen.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): Make it work becomes "Make a demo", a quick clickable demo, because Lane said: "it's taking too long because it should just be a demo, not a 'working app'. Meaning, it builds it as a functional mock that the user can press buttons and go through the happy paths. It should obviously NOT be the full app at this stage. The purpose is for the user to be able to test the happy paths, provide feedback (if needed) and then turn it into a backlog to actually build." Even a demo written as one HTML page in one reply did not finish in 20 minutes on Opus high (12 screens is about 50,000 tokens of markup to write again), so the agent now writes only the wiring: `start` and `taps` (screen, data-el, the screen it goes to or "back", and canned texts it sets on later screens). Playout builds the page from the drawn screens themselves, one shown at a time, and checks that every drawn screen is reachable by taps from the start. The real run took 45 seconds. The earlier tries (a whole working app over many turns, a 45-minute limit) are dropped.

## Desired behavior

Each concept covers the whole app a person would use, not three screens of one path (Lane: "the prototyping feature seems a bit too basic... I see only 3 screens for the Budgeting app"): every screen of its core journeys plus first run or onboarding, detail, add and edit, settings, and the empty or error states that matter, typically 8 to 12 screens, the entry screen first. Drawing that many stays fast and consistent: one orchestrator, workers drawing a few screens each in parallel, all given the same direction tokens and the first drawn screen as their style reference, with a live line per worker. The canvas, the spec and Make a demo handle every screen; the demo reaches all of them.

Make a demo (it was "Make it work") builds a quick clickable demo of the concept, not the app: the person taps through the happy paths, gives feedback, and then turns the concept into a backlog to build. It is the drawn screens themselves tied together by taps: buttons go where the spec says, canned texts show what the person just did (adding a planned purchase changes the shown balance), and anything off the happy path does nothing; no real validation, edge cases or full business logic; the agent writes only the taps, in one reply, in about 2 minutes for 12 screens.

Autopilot keeps the previous concepts until a new run has written its own (swap at the end, never an empty canvas); research runs as parallel workers per source (competitors, App Store reviews with retry/fallback, community posts) under the orchestrator, each with live lines like "Reading App Store reviews for YNAB", and requires sourced first-hand complaints per main competitor or says plainly it could not find them; visual design defaults to the recommended agent (Opus, high) when available, shown and settable on the form; the form shows Advanced and Start starts autopilot at once; Stop is acknowledged at once and the list ends within a second of the server stopping; market research is on by default in autopilot mode; the live list scrolls into view; plain-language status; the spec pane resets on tab switch; status bar contrast follows the screen; tabs deep-link; guide-mode wording hidden in autopilot; screens may scroll and the spec says so; icons are described; every visible text has a data-el.

## Definition of done

```gherkin
Scenario: A concept is the whole app
  Given autopilot at Moderate depth for the finance brief
  When it draws its concepts
  Then each concept has 8 to 12 screens on the canvas, the entry screen first, including first run, detail, add or edit, settings and an empty or error state
  And the live list showed a line per drawing worker, each drawing a few screens at once after the entry screen
  And Make a demo on one concept builds a demo that reaches every one of its screens

Scenario: Make a demo builds a quick clickable demo of the happy paths
  Given a drawn concept with 12 screens and the visual design agent Claude Opus, high
  When I press "Make a demo" on its tab
  Then one agent reply wires the drawn screens into the demo in about 2 minutes
  And tapping through its happy paths reaches every drawn screen
  And adding a planned purchase changes the balance it shows
  And nothing on the page says "working app"

Scenario: Re-run keeps the old concepts until the new ones exist
  Given a concept with 3 autopilot concepts
  When I run autopilot again and press Stop while it draws
  Then the 3 earlier concepts are still on the canvas

Scenario: Research brings first-hand complaints
  Given autopilot with web research on for the finance brief
  When research finishes
  Then research.md lists sourced user complaints for at least three named competitors
  And the live list showed one line per research source while it ran

Scenario: Recommended visual agent by default
  Given Claude Code with Opus is available
  When I start a new concept with "Let the agent run it"
  Then the form shows visual design as Opus at high effort
  And pressing Start starts autopilot without a second button

Scenario: Stop is acknowledged
  Given autopilot is drawing
  When I press Stop
  Then the list says it is stopping at once and shows stopped within a second of the run ending
```
