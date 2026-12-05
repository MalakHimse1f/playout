# PL-039: Verify the long Layout information card with a real agent

Enhancement
Category: Minor bugs
Serves: Better tools
Changes: flow Layout information card

## Desired behavior

```gherkin
Scenario: Fill the long information card
  Given a real agent has gathered information for a project and feature
  When the owner opens the long information card in Layout
  Then the applicable card fields show the agent’s findings
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Read the footing
  Given the card contains both findings and assumptions
  When the owner reviews those fields
  Then the card distinguishes the findings, assumptions and missing information
```
