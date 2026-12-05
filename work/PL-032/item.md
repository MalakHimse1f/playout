# PL-032: Apply the humanizer rules to agent-generated text

Enhancement

## Desired behavior

Decided 2026-12-04 by the orchestrator for Lane (overnight run; Lane may change it): Lane's humanizer skill is the source of truth. Playout keeps a copy of its rules in the repository (docs/HUMANIZER.md, refreshed from ~/.claude/skills/humanizer/SKILL.md by hand), and every agent prompt that writes text for people includes it. Quoted evidence and the user's own words are never rewritten.

The question was: Which humanizer rules should Playout use as the source of truth?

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
