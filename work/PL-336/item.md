# PL-336: Agent settings trust given before PL-327 stays in trusted-commands.json forever

Bug
Category: Minor bugs
Parent: PL-327
Serves: Better tools
Changes: flow command trust

## Current behavior

Found by the PL-327 run and review (2026-12-06). Agent settings trust given before PL-327 was keyed by content alone. Those entries now match nothing, but nothing ever removes them from `$PLAYOUT_HOME/trusted-commands.json`.

## Desired behavior

Entries that can no longer match are removed the next time trust is written.

## Definition of done

```gherkin
Scenario: Old content-only entries
  Given trusted-commands.json holds an agent settings entry keyed by content alone
  When the owner trusts a project's agent settings
  Then the old entry is gone from the file
```
