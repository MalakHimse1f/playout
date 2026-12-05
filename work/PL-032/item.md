# PL-032: Apply the humanizer rules to agent-generated text

Enhancement

## Desired behavior

Decided 2026-12-04 by the orchestrator for Lane (overnight run; Lane may change it): Lane's humanizer skill is the source of truth. Playout keeps a copy of its rules in the repository (docs/HUMANIZER.md, refreshed from ~/.claude/skills/humanizer/SKILL.md by hand), and every agent prompt that writes text for people includes it. Quoted evidence and the user's own words are never rewritten.

The question was: Which humanizer rules should Playout use as the source of truth?

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the rules go into the system text right after STEERING.md, so every stage that loads steering gets them once (ground to review, layout comment replies, arranged versions), plus kit comment replies and the component, device, surface and preset kit proposals, whose `summary` and `missing` are prose. Per-screen wireframe calls of the decisions stage return only drawings and get steering without the rules. The build lead's routing call, backlog builds in other repositories and the Spec Kit comparison run are left out: they return routing data, follow another repository's rules, or must stay as Spec Kit ships. docs/HUMANIZER.md drops the skill's frontmatter and its "How to work" and "What to return" steps, which are about rewriting pasted text. The validator now also rejects en dashes in the agent's own words. Text inside double quotes (straight or curly), `source` and the other quoted keys, and wire text copied verbatim from the fixture keep their dashes. The other rules stay in the prompt, with no new linter.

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
