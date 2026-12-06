# PL-370: The waiting note tells app users to run with --auto and Agent activity doesn't say why it waits

Bug
Category: UI/UX
Parent: PL-170
Serves: Better tools
Changes: All screens/Agent activity

## Current behavior

Found by the PL-170 run and review (2026-12-06). When a run stops because people are waited on, its note says "Decide them, or run with --auto." even in the web app, where there is no `--auto`. Agent activity says "Waiting before Decisions." but not why (for example that facts need a confirmed answer).

## Desired behavior

In the app the note says what the person can do there, and Agent activity says what it is waiting for.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the run carries its reason (facts, concept or decisions) with the stage it waits before, and each surface words it itself. Agent activity says "Waiting before Decisions: the facts need a confirmed answer. Confirm them in Decide, then draw the decisions."; for the other reasons "Redraw them from Brief, then lay it out again." and "Choose them in Decide, then lay it out again." (or "then run the plan again"). The note itself says only what the run waits for.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the command line keeps --auto only where --auto goes on: "Confirm them in the Decide step, or run with --auto." for facts and "Choose them with playout choose, or run with --auto." for open decisions. Decisions drawn for earlier concept settings wait even with --auto, so that line says "Run with --from decisions to redraw them." Its reason now reads "the decisions are from earlier concept settings" instead of an instruction.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a waiting run of another feature says the same line in its Agent activity row instead of "Done".

## Definition of done

```gherkin
Scenario: Waiting in the app
  Given a single decisions run waits because facts need a confirmed answer
  When I read Agent activity
  Then it says the facts need a confirmed answer and does not mention --auto
```
