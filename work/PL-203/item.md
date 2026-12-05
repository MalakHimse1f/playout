# PL-203: Concept drawings can still fix the page size and show scrollbars

Bug

## Current behavior

In PL-184's real run an agent fixed `html` and `body` to 402x874px, so concept screens showed scrollbars. `guidance/stages/draw.md` now forbids it, but `drawProblems` does not reject it, so a drawing or change that ignores the guidance is accepted. If the disk fails partway through writing a change (`src/server/concept-change.js` ~96), the concept is left half-changed (Undo recovers it). Found by the PL-184 run and review, 2026-12-05.

## Desired behavior

drawProblems rejects fixed sizes or overflow on html and body so the agent is asked to fix it, and a change is written all-or-nothing (temp folder, then swap).

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): drawProblems refuses any `width`, `height`, `overflow`, `overflow-x` or `overflow-y` set on html, body or :root (in a style block, including inside @media, or a style attribute), as `guidance/stages/draw.md` says "never set a width or height". `min-height` and `max-width` stay allowed, since the guidance uses `min-height: 100vh` to pin to the bottom. It is a text check, not a CSS parser. A change is written whole to `.next/` inside the concept folder first; only when every file is written are screens/, spec.md and concept.json moved in by rename, each one it replaces moving to `previous/` for Undo, with concept.json last so the new revision shows only once the rest is in. A crash between two renames (not a disk-full write) can still leave a mix, which Undo puts back.

## Definition of done

```gherkin
Scenario: Fixed page size refused
  Given a drawing reply whose screen sets html to width 402px and height 874px
  When Playout checks the reply
  Then it is sent back to the agent to fix
```
