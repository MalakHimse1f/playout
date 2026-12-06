# PL-508: Each waiting reason's instruction is kept in one place, so a new reason cannot show no instruction

Enhancement
Category: Enhancements
Parent: PL-370
Serves: Better tools
Changes: flow decisions run

## Desired behavior

Found by the PL-370 run and review (2026-12-06). The instruction for each reason a run waits for people is written twice, in src/server/cli.js and src/web/js/backlog/progress.js, each keyed by the reason name from pipeline.js WAITING. A new reason added to WAITING silently shows no instruction in either place. The reasons and their instructions live together, or a test fails when a reason has no instruction in the app or the command line.

```gherkin
Scenario: A new waiting reason without an instruction is caught
  Given a new reason is added to the pipeline's waiting reasons
  When the test suite runs
  Then a test fails until the app and the command line each have an instruction for it
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Every waiting reason has an instruction
  Given the test suite
  When it runs
  Then a test checks that every waiting reason has an instruction in the app and in the command line
```
