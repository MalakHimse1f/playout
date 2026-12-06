# PL-327: Trusting an agent settings file trusts identical copies in every other repository

Bug
Category: Serious bugs
Parent: PL-316
Serves: Better tools
Changes: flow command trust

## Current behavior

Found by the PL-316 review (2026-12-06). Agent settings trust is keyed to the file's name and exact content in every folder, not per project, so work trees just work. But a new clone that carries a settings file identical to one the owner trusted elsewhere is trusted silently, even when that file points at code inside the repository (for example `tools/x.mjs`) that differs there.

## Desired behavior

Trust for agent settings is scoped to the repository (and its work trees), so a copy in another repository asks again.

## Definition of done

```gherkin
Scenario: Same opencode.json in a stranger's repo
  Given the owner trusted an opencode.json in project A
  When the owner builds a cloned project B with an identical opencode.json
  Then Playout asks to trust B's opencode.json
```
