# PL-607: The shared stage-test fixture's stack line is itself unsupported by its PROJECT.md

Bug
Category: Minor bugs
Parent: PL-439
Serves: Better tools
Changes: flow tests

## Current behavior

Found by the PL-439 run and review of PR #8 (2026-12-08). The stack line "iPhone, iOS 27" in the shared stage-test fixture cites a PROJECT.md that does not say it, so since PL-439 every stage test that uses it carries it as an assumption, which can hide what a test means to check.

## Desired behavior

The fixture's PROJECT.md states the stack it cites, so the line stays a fact in every stage test.

## Definition of done

```gherkin
Scenario: Fixture stack line
  Given the shared stage-test fixture
  When ground is applied
  Then "iPhone, iOS 27" is a fact, not an assumption
```
