# PL-502: The top bar tests load the page once with --dump-dom, so they cannot catch the step tabs folding after a width or label change

Bug
Category: Minor bugs
Parent: PL-371
Serves: Better tools
Changes: flow tests

## Current behavior

Found by the PL-371 run and review (2026-12-06). The top bar tests in test/web/activity-status.test.js and test/web/steps-mobile.test.js run Chrome with --dump-dom. That never re-checks the step tabs after the page first loads, so the tests cannot catch the tabs folding into the picker after a width or label change.

## Desired behavior

The top bar tests drive a live page, change its width and the Agent activity label, and check the step tabs after each change.

## Definition of done

```gherkin
Scenario: A test catches the tabs folding after a label change
  Given the top bar test shows a feature at 1440 px
  When the Agent activity label changes to a longer one
  Then the test checks the step tabs again and fails if they folded
```
