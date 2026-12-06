# PL-501: On the home and project bars the Agent activity title is still cut mid-word

Bug
Category: UI/UX
Parent: PL-371
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-371 run and review (2026-12-06). PL-371 cuts the Agent activity title after a whole word only on the workspace bar. On the other bars, such as home and project, the title is still cut mid-word at the bar's cap, for example "Waiting f...".

## Desired behavior

On every bar the Agent activity title is cut only after a whole word, with its full words in the control's accessible name and hover title.

## Definition of done

```gherkin
Scenario: Activity title cut after a whole word on the home bar
  Given Agent activity says Waiting for people 12s
  And the title does not fit the home bar's cap
  When I view the home page
  Then the title ends after a whole word with an ellipsis
```
