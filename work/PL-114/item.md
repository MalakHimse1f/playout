# PL-114: Mac path warning covers only the new feature brief

Bug

## Current behavior

Only the New feature brief warns about a full Mac path. Own answers, comments, notes and the variant brief dialog don't. The warning ignores ~/ paths, cuts paths with spaces (/Users/lane/My Projects/app shows as /Users/lane/My), keeps a sentence's final period, and updates only on typing. The New feature box and variant dialog also trim the person's brief. Found by the PL-061 run and review, 2026-12-05.

## Desired behavior

Every own-words field warns about a full or ~/ Mac path, names it whole, updates on any change, and saves the words exactly as written.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a path's folder name may hold spaces when each further word starts with a capital letter or a digit and the word before ends no sentence (/Users/lane/My Projects/app, ~/Library/Application Support); a lowercase word after a space ends the path, so "/Users/lane/my projects/app" is named as /Users/lane/my. Briefs, comments, replies, answers to an agent's question and spec notes are sent and saved exactly as typed, blank edges included; spaces only are still refused (decided on review, replacing the first pass, which kept trimming comments, replies and notes).

## Definition of done

```gherkin
Scenario: Warn in every own-words field
  Given a person types ~/Documents/app into a comment
  When they look at the field
  Then a warning names the path and their words are kept as written
```

Also (PL-113 run, 2026-12-05): the brief warning's separate path check in `src/core/folders.js` still misses `file:///`, `\\server\share`, `$USERPROFILE` and `%LOCALAPPDATA%`, which the check-command detector in `src/server/migrate.js` now catches; share one detector.
