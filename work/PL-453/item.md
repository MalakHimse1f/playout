# PL-453: A demo tap's canned text renames a select's first option and does nothing on a checkbox or radio

Bug
Category: Minor bugs
Parent: PL-234
Serves: Better tools
Changes: Concepts canvas/demo frame

## Current behavior

Found by the PL-234 review (2026-12-06). Since PL-234 canned text aimed at a field shows as its value. On a `select` it renames the first option instead of choosing a value. On a checkbox or radio it changes nothing a person can see.

## Desired behavior

Canned text on a `select` chooses the option with that text or value. On a checkbox or radio it checks or unchecks the control.

## Definition of done

```gherkin
Scenario: Canned text on a select
  Given a demo tap whose canned text is "Monthly" aimed at a select with a Monthly option
  When the tap is played
  Then the select shows Monthly as its chosen option
  And no option is renamed
```
