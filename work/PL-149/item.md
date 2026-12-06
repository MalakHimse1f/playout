# PL-149: Checks settings say every command is offered to agents

Bug
Category: Serious bugs
Parent: PL-092
Serves: Better tools
Changes: Settings/Checks intro

## Current behavior

Since PL-092 each code folder can have a setup command, which build agents can't run, but the Checks section's intro in Settings still says its commands are offered to build agents. Only the setup row's own help explains the difference. Found by the PL-092 runner, 2026-12-05.

## Desired behavior

The Checks intro says which commands agents may run (build and test) and which only Playout runs (setup).

## Definition of done

```gherkin
Scenario: Read the Checks section
  Given a project has a setup command
  When the owner opens Settings > Checks
  Then the intro says setup runs before the agent and agents cannot run it
```
