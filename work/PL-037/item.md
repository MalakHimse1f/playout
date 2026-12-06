# PL-037: Verify native runtime evidence for the T3 Code benchmark

Enhancement
Category: Minor bugs
Serves: Better tools
Changes: flow native benchmark

## Desired behavior

```gherkin
Scenario: Run Thread Waypoint on native targets
  Given the Thread Waypoint benchmark covers iOS and Android in addition to web
  When the built change runs in its native target poses
  Then runtime evidence shows which behaviors pass and any unresolved accessibility behavior
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Judge native behavior
  Given the native benchmark has runtime evidence
  When the reviewer records its verdicts
  Then each native verdict identifies evidence from its platform and pose
```
