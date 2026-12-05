# PL-044: Verify a real agent sees a corrected work order

Enhancement
Category: Minor bugs
Serves: Better tools
Changes: flow corrected work orders

## Desired behavior

```gherkin
Scenario: Report a wrong line from the repository
  Given a real outside agent has read a released order
  When it reports a line that cannot work and engineering corrects it
  Then the correction is recorded in a new version and only the affected order reopens
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Resume after the correction
  Given the work order was reopened by the accepted correction
  When the next real agent reads the order
  Then it can see the new line and what changed since the previous version
```
