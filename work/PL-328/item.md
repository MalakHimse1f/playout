# PL-328: A phone build stops its agents when the work tree's settings differ from the folder

Bug
Category: Moderate bugs
Parent: PL-316
Serves: Better tools
Changes: flow phone builds

## Current behavior

Found by the PL-316 review (2026-12-06). A phone build's work tree can hold an agent settings file differently from the project folder (line endings, uncommitted changes). Its agents are then stopped for untrusted settings and the phone offers no way to trust them.

## Desired behavior

A phone build checks the work tree before starting and says on the phone that settings need trusting on the Mac.

## Definition of done

```gherkin
Scenario: Work tree settings differ
  Given the owner trusted opencode.json in the project folder
  And the work tree's copy has other line endings
  When the owner starts a phone build
  Then the phone says agent settings need trusting on the Mac
  And no agent starts
```
