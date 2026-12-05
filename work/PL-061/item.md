# PL-061: Machine paths and small format leftovers

Bug

## Source

Final judge panel on PL-050 (Opus medium, Opus high and GPT-6.2 sol), 2026-12-04. The first case was reproduced by an Opus judge; the others are as the judges reported them.

## Desired behavior

Follow docs/REPOSITORY-FORMAT.md sections 3.1 and 5 in these remaining cases:

- Machine paths in check commands still reach the shared `playout.json`: a path right after `-I`, a comma, `@` or a backtick, a quoted path whose first folder starts with a space, and a home path with a non-English user name such as `~jörg/bin/lint`. They belong in `.playout/local.json`.
- A full Mac path typed inside a person's own words, such as a brief, is kept as written. Own words are never rewritten, so Playout should warn the person before it is saved or committed.
- The offered `.playout/.gitignore` tracks a stray file placed directly in `.playout/features/`, which Playout treats as local only.
- An own answer whose first or last line is blank is refused when sent, and an indented blank last line in a decision file is dropped when read. Decide with Lane which rule wins: the agreed clarification refuses own words that start or end with an empty line, while section 3.1 says the text is stored exactly as written.
