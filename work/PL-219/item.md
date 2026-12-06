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

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the brief asks for a screen when its text names a screen word (screen, page, view, tab, dialog, form, UI) that the words just before it do not negate ("no screen", "without a new page"). The layout has drawings when any screen has a drawn or same-as pose. A concept or any scenario that is not `system` is screen work as before.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a stage marks an assumption that changes build behavior with a note that begins "Assumed (changes the build)", or with `changes_build: true` on an assumed settled line or existing screen. The steering guide tells every stage so. Assumptions in records written before the flag existed carry no mark and count as not changing the build, so a slice already handed off or released is not pulled back by this change.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the person decides on the ready check's "Assumptions listed" line in the Spec. Each held assumption has Accept as default and Answer. Product, engineering and the lead may decide; agents may not. The decision is stored in `assumptionCalls` keyed by the assumption's kind and words, so new words need a new decision. It counts in the spec version, cannot change after hand-off, and every output lists the assumption with "Accepted as the default by NAME (seat)" or "Answered by NAME (seat): ANSWER".

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the evidence rule applies to the ground stage's existing-screen claims, the claims the work order prints under "Existing screen evidence". When ground is applied, Playout reads the cited file from the code folders, the project folder or its `.playout` folder. Every key word of the screen's name has to appear in that file as a whole word, in any case. Words shorter than three letters and generic words such as "screen" are skipped. When the file is missing or leaves a key word out, the claim is marked assumed and as changing the build, and it says why. Web links are not checked. No agent runs in this check.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): "acceptance is set" means the playbook in effect states `acceptance` as true or false. A slice whose ready check passed while it is unset says `acceptance not set` in `backlog.json`.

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
