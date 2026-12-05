# PL-062: A decision note with an em dash is saved instead of refused

Bug

## Source

PL-051 runner, 2026-12-04, while checking answers against the contract. The code and one test come from PL-050.

## Desired behavior

docs/REPOSITORY-FORMAT.md (section 14, decision 3, and the PL-050 clarifications): a writer for a repository without the line `- Custom answers: Choice Other with Own answer.` refuses a `Note:` that contains an em dash, with the reason, and writes nothing. Today Playout saves such a note, and a PL-050 test asserts that it does. With the line present, the note is saved exactly as written.
