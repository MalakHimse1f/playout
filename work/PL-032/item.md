# PL-032: Apply the humanizer rules to agent-generated text

Enhancement

## Desired behavior

Decision needed: Which humanizer rules should Playout use as the source of truth?

```gherkin
Scenario: Generate Playout content
  Given a Playout agent produces text for the user
  When its result appears in the app or in an export
  Then the text follows Lane’s humanizer rules and preserves quoted evidence
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Check the generated text
  Given the owner’s humanizer rules are available
  When a panel reads text from research, decisions and work orders
  Then the text meets the rules while retaining facts, sources and the user’s own wording
```
