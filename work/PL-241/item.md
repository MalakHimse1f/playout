# PL-241: A code folder that is not its own git repository never runs its setup command

Bug
Category: Minor bugs
Parent: PL-149
Serves: Better tools
Changes: Settings/Checks setup row

## Current behavior

Found by the PL-149 review (2026-12-05). Setup runs once per new work tree. A code folder that is not its own git repository, or has no commit yet, gets no work tree, so its setup command never runs, although Settings says setup runs before the agent starts. The comments at src/server/build.js and src/server/backlog-builds.js also still say "every folder's check commands" without "except setup".

## Desired behavior

Setup runs before the agent for every code folder that has one, or the setup row says why it will not run for that folder. The two comments say setup is excluded.

## Definition of done

```gherkin
Scenario: Setup for a folder without its own repository
  Given a code folder that is not a git repository has a setup command
  When a build starts
  Then the setup command runs before the agent, or the setup row says it cannot run there
```
