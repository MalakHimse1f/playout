# PL-439: Only existing-screen claims are checked against the file they cite

Bug
Category: Serious bugs
Parent: PL-219
Serves: Better tools
Changes: flow ready check

## Current behavior

Found by the PL-219 run and review (2026-12-06). Since PL-219 an existing-screen claim whose cited file doesn't contain it becomes an assumption. Claims in conventions, stack lines and settled lines that cite a file are still not checked, so they can hand off as facts on evidence that doesn't say them.

## Desired behavior

Every claim that cites a file is checked the same way, and an unsupported one becomes an assumption.

Decided 2026-12-08 by the orchestrator for Lane (Lane may change it): the check covers ground's stack, navigation, catalog, conventions, supports and fixed lines and the settled lines of research and decisions, with the same rule as existing screens (every key word of the claim in the cited file). A line counts as citing a file only when its ref is one path ("PROJECT.md", "src/db.ts:12"), or for a settled line when its source starts with one ("PROJECT.md: data stays on the device"). Refs that name a person, a pinned profile scan or a page are not read. An unsupported line becomes assumed and says why, but only an existing screen is marked as changing the build, so the other lines are listed for engineering to confirm and do not hold the ready check.

## Definition of done

```gherkin
Scenario: Stack line cites the wrong file
  Given a stack line says the app uses SQLite and cites PROJECT.md
  And PROJECT.md does not mention SQLite
  When the ground stage is applied
  Then the stack line is listed as an assumption
```
