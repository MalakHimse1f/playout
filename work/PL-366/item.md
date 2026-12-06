# PL-366: Plain words for EPERM say read-only when Windows means the file is locked

Bug
Category: Minor bugs
Parent: PL-169
Serves: Better tools
Changes: flow order rebuild

## Current behavior

Found by the PL-169 run and review (2026-12-06). `writeFailureWords` in `src/core/legible.js` says "read-only" for EPERM, but on Windows EPERM also means another program has the file open. `writeFailureWords` and `asSentence` have no unit tests of their own.

## Desired behavior

The words for EPERM cover both cases (read-only or open in another program), and both helpers have unit tests.

## Definition of done

```gherkin
Scenario: File open in another program on Windows
  Given an order file is held open by another program on Windows
  When the rebuild can't write it
  Then the note says the file may be read-only or open in another program
```
