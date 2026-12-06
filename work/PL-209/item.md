# PL-209: A concept change killed mid-swap leaves a mixed concept, and a stray .next/ can be committed

Bug
Category: Serious bugs
Parent: PL-203
Serves: Better tools
Changes: flow concept change swap

## Current behavior

Since PL-203/PL-205/PL-186 (review 2026-12-05): if Playout is killed during a change's swap, or a roll-back rename itself fails, the concept is left part old, part new, and nothing recovers it on start; the next change or Undo deletes `.next/`. `.next/` and `previous/` count as canonical, so a left-over `.next/` would be tracked and committed. Autopilot drawing writes a concept file by file, so a failed save leaves a partial folder (hidden only because `concept.json` is missing). A link swapped in between the `writeTarget` check and the write is still followed (local attacker only).

## Desired behavior

On start Playout finishes or rolls back an interrupted swap so every concept is wholly old or wholly new; `.next/` is local-only and never tracked; autopilot drawing writes each concept through a temporary folder swapped in whole; writes open files without following links.

## Definition of done

```gherkin
Scenario: Killed during a change
  Given a concept change was interrupted after the screens were swapped in but before app/
  When Playout starts
  Then the concept is byte-identical to either the version before or the version after the change
  And no .next/ folder is left
```
