# PL-604: The cited-claim check needs every exact word, so true claims backed by code or paraphrased are demoted

Bug
Category: Moderate bugs
Parent: PL-439
Serves: Better tools
Changes: flow ready check

## Current behavior

Found by the PL-439 run and review of PR #8 (2026-12-08). The PL-439 check passes a claim only if every key word appears in the cited file. It does not split camelCase in code (`insetGrouped` does not count as "inset") and does not stem (`stores` does not count for "stored"), so claims the code or a paraphrase does back are often demoted to assumptions.

## Desired behavior

The check splits code identifiers into words and matches word stems, so a claim the file supports in other forms passes, while a claim with a key word the file lacks still fails.

## Definition of done

```gherkin
Scenario: Code identifier
  Given a convention "Lists use the inset grouped style" citing a file containing listStyle(.insetGrouped)
  When ground is applied
  Then the convention stays a fact

Scenario: Missing word still fails
  Given a stack line "SQLite" citing a PROJECT.md that never mentions SQLite
  When ground is applied
  Then it is stored as an assumption
```
