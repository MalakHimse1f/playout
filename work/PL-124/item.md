# PL-124: Serving the sample in place rewrites its files

Bug

## Current behavior

The habit-tracker sample's .playout/playout.json is version 1, so serving it in place rewrites it to version 2 and creates .playout/settings-log.jsonl, leaving tracked changes in the Playout repo; the sample has no .playout/.gitignore. The error for a folder without a project suggests playout init even from the web page. Found by the PL-077 run and review, 2026-12-05.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the sample ships the standard .playout/.gitignore only, not .gitattributes, as this item asks. The project-file error no longer carries a hint; the command line adds "Run: playout init" and the web page adds "choose New project on the home page and add this folder".

## Desired behavior

The sample ships at the current version with the standard .playout/.gitignore, so serving it leaves the repo clean, and the missing-project hint fits where the person opened it.

## Definition of done

```gherkin
Scenario: Serving the sample leaves it unchanged
  Given the shipped habit-tracker sample
  When the user serves it in place and opens it
  Then its tracked files are unchanged
```
