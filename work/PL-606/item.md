# PL-606: The evidence check also reads refs with two files, a path followed by words, or a file with no extension

Enhancement
Category: Enhancements
Parent: PL-439
Serves: Better tools
Changes: flow ready check

## Desired behavior

Found by the PL-439 run and review of PR #8 (2026-12-08). The PL-439 check reads a ref only when it is a single path. Refs naming two files ("PROJECT.md, AGENTS.md"), a path followed by words ("src/db.ts uses WAL") and files with no extension such as Makefile are never checked, so their claims pass unchecked. The check reads each file such a ref names.

```gherkin
Scenario: Two files cited
  Given a convention citing "PROJECT.md, AGENTS.md"
  And neither file says it
  When ground is applied
  Then the convention is stored as an assumption
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Two files
  Given a convention citing "PROJECT.md, AGENTS.md" that only AGENTS.md says
  When ground is applied
  Then it stays a fact

Scenario: No extension
  Given a stack line citing Makefile that Makefile does not say
  When ground is applied
  Then it is stored as an assumption
```
