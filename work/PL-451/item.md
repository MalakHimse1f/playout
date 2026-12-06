# PL-451: The comment on APP_POLICY still credits appProblems, which nothing calls since PL-208

Bug
Category: Minor bugs
Parent: PL-234
Serves: Better tools
Changes: flow Make a demo

## Current behavior

Found by the PL-234 review (2026-12-06). The comment on APP_POLICY in src/server/concepts.js (about line 129) says appProblems sends a reply with a link to another page back to the agent. Since PL-208 nothing outside the tests calls appProblems, so the comment is wrong and the function is dead code.

## Desired behavior

The comment says what really guards the demo against links to other pages, and appProblems is either called again or removed with its tests.

## Definition of done

```gherkin
Scenario: No dead link check
  Given the code under src/server
  When a reader looks for appProblems
  Then it is either called by Make a demo or gone
  And the APP_POLICY comment names only what runs
```
