# PL-061: Machine paths and small format leftovers

Bug

## Current behavior

Found by the final judge panel on PL-050 (Opus medium, Opus high and GPT-6.2 sol), 2026-12-04. The first case was reproduced by an Opus judge; the others are as the judges reported them.

- Machine paths in check commands still reach the shared `playout.json`: a path right after `-I`, a comma, `@` or a backtick, a quoted path whose first folder starts with a space, and a home path with a non-English user name such as `~jörg/bin/lint`.
- A full Mac path typed inside a person's own words, such as a brief, is kept as written with no warning.
- The offered `.playout/.gitignore` tracks a stray file placed directly in `.playout/features/`, which Playout treats as local only.
- An own answer whose first or last line is blank is refused when sent, but an indented blank last line in a decision file is dropped when read. The agreed clarification refuses own words that start or end with an empty line, while section 3.1 says the text is stored exactly as written.

## Desired behavior

Follow docs/REPOSITORY-FORMAT.md sections 3.1 and 5 in these cases: machine paths in check commands go to `.playout/local.json`; own words are never rewritten, but Playout warns the person before saving or committing a full Mac path in them; the offered `.gitignore` ignores stray files directly in `.playout/features/`; and reading and writing own answers follow one rule.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the agreed clarification wins. Own words that start or end with an empty line are refused when sent, and a decision file whose own answer starts or ends with an empty line (indented or not) is read as written and shown as a problem rather than silently trimmed. Section 3.1 gets a note pointing to that clarification.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a blank line after the own words that is not indented stays layout (the reader drops it, as the PL-050 clarification says); an indented one is part of the words, so it is kept and shown as a problem. The Mac path warning is a live inline warning under the New feature brief, shown while typing and before Start; it does not block saving and does not change the words. Other own-words fields (own answers, comments, notes) do not warn yet.

## Definition of done

```gherkin
Scenario: Machine paths in checks stay local
  Given a check command with a machine path after -I, a comma, @ or a backtick, in a quoted folder starting with a space, or under ~jörg
  When the project settings are saved
  Then the path is stored in .playout/local.json, not playout.json

Scenario: A machine path in own words is warned about
  Given a person types a full Mac path into a brief
  When they save it
  Then Playout warns them before saving and keeps their words as written

Scenario: Stray feature files stay local
  Given a file placed directly in .playout/features/
  When Playout offers its .gitignore
  Then that file is ignored

Scenario: One rule for blank edges in own answers
  Given a decision file whose own answer ends with an indented blank line
  When Playout reads it
  Then the text is not silently trimmed and the problem is shown
```
