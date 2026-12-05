# PL-100: A desktop settings save drops outside formatting edits

Bug

## Current behavior

A desktop playout.json save rewrites the whole file, so an outside edit that only changed formatting (key order, blank lines) is silently lost. Found by the PL-057 run and review, 2026-12-05.

## Desired behavior

A save keeps the file's existing formatting where it doesn't change values, or refuses when the bytes changed since the draft began.

## Definition of done

```gherkin
Scenario: Formatting-only outside edit is not lost silently
  Given an outside edit reorders keys in playout.json after a draft began
  When the desktop draft is saved
  Then the outside formatting is kept or the save is refused
```
