# PL-083: Other folders' checks only run when Playout runs them

Bug

## Current behavior

Since PL-029 each code folder can have its own checks. Two gaps were found by the PL-029 runner, 2026-12-05:
- Build agents can only run checks in the first folder. Another folder's checks run only when Playout runs them after the build.
- Builds reported from outside Playout don't record which folders they changed, so their Review can't show uncovered folders.

## Desired behavior

A build agent can run the checks of every folder it changes while it works. Builds reported from outside Playout can say which folders they changed, so Review shows coverage for them too.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the build agent may run every folder's build and test commands (the prompt asks it to run them in each folder it changes, and they count in its `checks`), but Playout still runs the other changed folders' checks itself after the call, as PL-029 does, so nothing rests on the agent's word alone. An outside build names its changed folders in a new optional `folders:` line of its update (comma separated labels; `--folders` on `playout update`, `"folders"` in the HTTP body). Review adds every kept update's folders to the folders Playout's own builds noted. An update without `folders` changes nothing: with no folders known at all, Review still runs every folder's checks.

## Definition of done

```gherkin
Scenario: Agent checks another folder
  Given a project has checks for its second folder
  When a build agent changes that folder
  Then the agent can run that folder's checks before it finishes

Scenario: Outside build changes a folder
  Given a build is reported from outside Playout with the folders it changed
  When the user opens Review
  Then changed folders without checks show as not covered
```
