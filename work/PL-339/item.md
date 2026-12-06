# PL-339: No test covers agent settings trust for git work trees made with relative paths

Bug
Category: Minor bugs
Parent: PL-327
Serves: Better tools
Changes: flow command trust

## Current behavior

Found by the PL-327 review (2026-12-06). git 2.48 can make work trees with `--relative-paths`, whose `gitdir` and back-link lines are relative. `repositoryOf` in `src/server/agent-config.js` reads them by hand, but no test covers that layout (the desktop has git 2.47).

## Desired behavior

A test builds a relative-path work tree layout and shows it shares its repository's trust.

## Definition of done

```gherkin
Scenario: Relative-path work tree
  Given a repository's agent settings are trusted
  And a work tree of it was made with relative paths
  When the owner builds in that work tree
  Then Playout does not ask again
```
