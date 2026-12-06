# PL-040: Verify the remaining agent connections with real runs

Enhancement
Category: Minor bugs
Serves: Better tools
Changes: flow agent connections

## Desired behavior

```gherkin
Scenario: Run an unproved connection
  Given an enabled agent connection has its required packages and credentials
  When the owner runs a supported Playout task through it
  Then the task returns a usable result and the agent identity is shown
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Review connection coverage
  Given fx, OpenCode, Kiro, Pi, Muse Code, Grok Build and an ACP Registry connection are available
  When each gets a real run through its supported path
  Then the evidence records a result or the specific blocking error for each connection
```
