# PL-036: Verify copied orders with a real outside agent

Enhancement
Category: Minor bugs
Serves: Better tools
Changes: flow outside agent orders

## Desired behavior

```gherkin
Scenario: Start with the copied order
  Given the owner copies a released work order into a fresh Claude Code or Codex session with access to the project
  When the agent follows the handoff
  Then it finds and reads the work order, spec, drawings and code
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Write back the result
  Given the outside agent built the order or found a blocking question
  When it reports its result using the copied instructions
  Then Playout records done or the question on the correct order
```
