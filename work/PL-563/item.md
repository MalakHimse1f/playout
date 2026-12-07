# PL-563: The repository has SECURITY.md and CONTRIBUTING.md

Enhancement
Category: Enhancements
Serves: Better tools
Changes: flow contributing

## Desired behavior

Found by the review of PR #1 (2026-12-07). The public repository has no SECURITY.md and no CONTRIBUTING.md. SECURITY.md says how to report a vulnerability privately. CONTRIBUTING.md says how to propose a change: a branch, a pull request, the `backlog` and `test` checks passing, and a review before it merges.

```gherkin
Scenario: The README points to both files
  Given the README
  When a reader opens its Contributing section
  Then it links CONTRIBUTING.md and SECURITY.md
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: A contributor finds how to propose a change
  Given the repository on GitHub
  When a contributor opens CONTRIBUTING.md
  Then it names the branch, the pull request, the checks and the review

Scenario: A reporter finds how to report a vulnerability
  Given the repository on GitHub
  When a reporter opens SECURITY.md
  Then it says how to report a vulnerability privately
```
