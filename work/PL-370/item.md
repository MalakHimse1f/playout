# PL-370: The waiting note tells app users to run with --auto and Agent activity doesn't say why it waits

Bug
Category: UI/UX
Parent: PL-170
Serves: Better tools
Changes: All screens/Agent activity

## Current behavior

Found by the PL-170 run and review (2026-12-06). When a run stops because people are waited on, its note says "Decide them, or run with --auto." even in the web app, where there is no `--auto`. Agent activity says "Waiting before Decisions." but not why (for example that facts need a confirmed answer).

## Desired behavior

In the app the note says what the person can do there, and Agent activity says what it is waiting for.

## Definition of done

```gherkin
Scenario: Waiting in the app
  Given a single decisions run waits because facts need a confirmed answer
  When I read Agent activity
  Then it says the facts need a confirmed answer and does not mention --auto
```
