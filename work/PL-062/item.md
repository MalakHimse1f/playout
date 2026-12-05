# PL-062: A decision note with an em dash is saved instead of refused

Bug

## Current behavior

Found by the PL-051 runner, 2026-12-04, while checking answers against the contract. The code and one test come from PL-050. In a repository without the line `- Custom answers: Choice Other with Own answer.`, Playout saves a decision `Note:` that contains an em dash, and a PL-050 test asserts that it does.

## Desired behavior

docs/REPOSITORY-FORMAT.md (section 14, decision 3, and the PL-050 clarifications): a writer for a repository without the line `- Custom answers: Choice Other with Own answer.` refuses a `Note:` that contains an em dash, with the reason, and writes nothing. With the line present, the note is saved exactly as written.

## Definition of done

```gherkin
Scenario: Em dash note refused without custom answers
  Given a repository without the Custom answers line
  When a person answers a decision with a note containing an em dash
  Then the answer is refused with the reason
  And nothing is written

Scenario: Em dash note kept with custom answers
  Given a repository with the line "- Custom answers: Choice Other with Own answer."
  When a person answers a decision with a note containing an em dash
  Then the note is saved exactly as written
```
