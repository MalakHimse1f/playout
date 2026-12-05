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

## Desired behavior

Autopilot keeps the previous concepts until a new run has written its own (swap at the end, never an empty canvas); research runs as parallel workers per source (competitors, App Store reviews with retry/fallback, community posts) under the orchestrator, each with live lines like "Reading App Store reviews for YNAB", and requires sourced first-hand complaints per main competitor or says plainly it could not find them; visual design defaults to the recommended agent (Opus, high) when available, shown and settable on the form; the form shows Advanced and Start starts autopilot at once; Stop is acknowledged at once and the list ends within a second of the server stopping; market research is on by default in autopilot mode; the live list scrolls into view; plain-language status; the spec pane resets on tab switch; status bar contrast follows the screen; tabs deep-link; guide-mode wording hidden in autopilot; screens may scroll and the spec says so; icons are described; every visible text has a data-el.

## Definition of done

```gherkin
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
