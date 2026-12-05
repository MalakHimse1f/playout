# PL-100: A desktop settings save drops outside formatting edits

Bug

## Current behavior

A desktop playout.json save rewrites the whole file, so an outside edit that only changed formatting (key order, blank lines) is silently lost. Found by the PL-057 run and review, 2026-12-05.

## Desired behavior

A save keeps the file's existing formatting where it doesn't change values, or refuses when the bytes changed since the draft began.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): refuse, not keep formatting. The desktop playout.json draft keeps the revision its base was read at, the SHA-256 of the file's bytes (as the PROJECT.md and AGENTS.md drafts already do), and its save names that revision; until now it named the settings revision read just before saving, so a reordered key or blank line under a draft was merged by value and rewritten away. Any byte change under unsaved edits is now refused with "playout.json changed on disk while you were editing, and saving would write over that change. Discard your draft to load the file as it is now, then make your changes again." This also refuses an outside change of another setting that the draft used to merge on top of; a format-keeping writer would let that merge come back.

## Definition of done

```gherkin
Scenario: Formatting-only outside edit is not lost silently
  Given an outside edit reorders keys in playout.json after a draft began
  When the desktop draft is saved
  Then the outside formatting is kept or the save is refused
```
