# PL-320: The trust dialog labels local.json commands like Settings commands and hides where setup runs

Bug
Category: Minor bugs
Parent: PL-148
Serves: Better tools
Changes: Backlog/trust dialog

## Current behavior

Found by the PL-148 review (2026-12-06). In the trust dialog, commands from a cloned `.playout/local.json` are labelled like Settings commands, and folder setup commands do not show which folder they run in.

## Desired behavior

Each command in the dialog says which file it comes from and which folder it runs in.

## Definition of done

```gherkin
Scenario: A setup command from local.json
  Given a cloned local.json sets a setup command for the folder api
  When the trust dialog opens
  Then the command is labelled as from local.json and runs in api
```
