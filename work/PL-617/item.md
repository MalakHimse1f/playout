# PL-617: The Owner seat passes checks meant only for agents

Bug
Category: Minor bugs
Parent: PL-612
Serves: Better tools
Changes: flow agent estimates

## Current behavior

Found by the review of PR #11, the PL-612 Owner seat (2026-12-10). The shared seat check lets the Owner through every gate, the gates that only agents may pass included: agent estimates, deeper estimates and visual directions. No route lets a person reach those operations today, so nothing happens yet, but a new route would let the Owner write what only an agent should.

## Desired behavior

Gates that only agents may pass refuse the Owner, as they refuse every other person.

## Definition of done

```gherkin
Scenario: Agent-only operation
  Given an operation only an agent may do
  When it is called with the Owner seat
  Then it is refused
```
