# PL-219: Ready check passes when a slice says it has no screen but has wireframes, and when assumptions change the build

Bug
Category: Serious bugs
Serves: Better tools
Changes: flow ready check

## Current behavior

In the engineer-ready audit (docs/research/engineer-ready-audit.md), a live run for a habit streak screen exported a spec that said "Layouts cover every scenario and every state: No screen in this slice" next to twelve wireframes. The only scenario was classified `system`, so the layout line in `src/core/record.js` skipped all screen and state coverage, even though the brief asked for a screen.

The "Assumptions listed" line always passes. The same export passed with 16 assumptions. One of them changed build behavior: an unmarked today keeps yesterday's streak until midnight.

The work order cited `PROJECT.md` as evidence of an existing Streak screen. That `PROJECT.md` held only the default prompt. Nothing checks that cited evidence says what the claim says.

`backlog.json` said `ready to hand off` while acceptance was still unset.

## Desired behavior

The layout line treats a slice as screen work when the brief asks for a screen, when any scenario is a screen scenario, or when the layout has drawings. Then the usual scenario and state coverage applies. "No screen in this slice" appears only when none of those is true.

Each assumption says whether it changes build behavior. The assumptions line fails while any such assumption has no owner decision. An owner can accept it as the default, which keeps it visible in the handoff, or answer it. Assumptions that do not change build behavior still pass and stay listed for engineering.

A claim about existing behavior must point at evidence that contains it. When the cited file does not support the claim, the claim becomes an assumption and is listed with the others.

`backlog.json` says `ready to hand off` only when the ready check passed and acceptance is set.

## Definition of done

```gherkin
Scenario: A requested screen is not skipped
  Given the brief asks for a screen and the only scenario is classified system
  And the layout has drawings
  When the ready check runs
  Then the layout line checks scenario and state coverage
  And it does not say "No screen in this slice"

Scenario: A truly screenless slice still passes
  Given the brief asks for no screen and every scenario is system work
  And the layout has no drawings
  When the ready check runs
  Then the layout line passes with "No screen in this slice"

Scenario: An assumption that changes the build holds the slice
  Given an assumption says it changes build behavior and no owner has decided it
  When the ready check runs
  Then the assumptions line fails and names that assumption

Scenario: An accepted default is shown, not hidden
  Given an owner accepts that assumption as the default
  When I export the handoff
  Then the ready check passes
  And the handoff lists the assumption as an accepted default with its owner

Scenario: Unsupported evidence becomes an assumption
  Given a work order cites PROJECT.md for an existing Streak screen
  And PROJECT.md does not mention a Streak screen
  When the work order is checked
  Then the claim is listed as an assumption instead of a fact

Scenario: Backlog status follows acceptance
  Given the ready check passed but acceptance is unset
  When backlog.json is written
  Then its status is not "ready to hand off"
```
