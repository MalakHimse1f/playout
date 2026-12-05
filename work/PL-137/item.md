# PL-137: Other agent adapters may not run other folders' checks

Bug
Category: Minor bugs
Parent: PL-083
Serves: Better tools
Changes: flow agent adapters

## Current behavior

Since PL-083 Claude build agents may run every folder's checks. The ACP and Codex adapters don't use the allowed-commands list, and whether those agents can run another folder's checks hasn't been checked. PL-083 also assumes Claude accepts `cd <folder> && <command>` without a real-agent test. Found by the PL-083 run, 2026-12-05.

## Desired behavior

Every adapter lets a build agent run each changed folder's checks, confirmed with a fake agent per adapter.

## Definition of done

```gherkin
Scenario: Codex agent changes the second folder
  Given a project has checks for its second folder
  When a Codex or ACP build agent changes that folder
  Then the agent can run that folder's checks before it finishes
```
