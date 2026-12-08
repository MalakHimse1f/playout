# PL-601: Facts-stage answers cite files but are not checked against them

Bug
Category: Serious bugs
Parent: PL-439
Serves: Better tools
Changes: flow ready check

## Current behavior

Found by the PL-439 run and review of PR #8 (2026-12-08). Since PL-439, ground's lines and the settled lines of research and decisions are checked against the file they cite. Answers of the Facts stage (`found` with a `ref`) also cite files but are not checked, so a found answer the cited file does not say is still handed off as a fact.

## Desired behavior

A Facts answer that cites a file is checked the same way: if the file does not say it, it is kept as an assumption with the reason.

## Definition of done

```gherkin
Scenario: Facts answer not in its file
  Given a Facts answer "Accounts sign in with email" citing PROJECT.md
  And PROJECT.md never mentions email
  When the Facts stage is applied
  Then the answer is stored as an assumption with the reason that PROJECT.md does not mention it
```

Decided 2026-12-08 by the orchestrator for Lane (Lane may change it): a Facts answer its cited file does not say is listed with the feature's assumptions (with the reason, so the ready check's assumptions line counts it) only until a person confirms an answer to that fact. A person's confirmed answer takes the place of what the Facts stage found; an agent's assumed answer keeps the reason in its line.
