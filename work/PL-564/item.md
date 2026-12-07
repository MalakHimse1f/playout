# PL-564: The README's License section leaves out third-party notices and the changed-file rule

Bug
Category: Minor bugs
Serves: Better tools
Changes: flow license

## Current behavior

Found by the review of PR #1 (2026-12-07). The README's License section names LICENSE and NOTICE only. It does not point to THIRD_PARTY_NOTICES.md or vendor/spec-kit/LICENSE, and does not say that changed files must carry a notice that they were changed (Apache 2.0 section 4(b)).

## Desired behavior

The License section points to THIRD_PARTY_NOTICES.md and vendor/spec-kit/LICENSE, and says that changed files must carry a prominent notice that they were changed.

## Definition of done

```gherkin
Scenario: A reader learns every licence obligation from the README
  Given the README
  When a reader opens its License section
  Then it links THIRD_PARTY_NOTICES.md and vendor/spec-kit/LICENSE
  And it says that changed files must carry a notice that they were changed
```
