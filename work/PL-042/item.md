# PL-042: Verify the full folderless prototype walkthrough on macOS

Enhancement
Category: Minor bugs
Serves: Better tools
Changes: flow folderless prototype

## Desired behavior

```gherkin
Scenario: Follow the concept workflow
  Given a person starts a folderless concept on macOS
  When they go through Layout and Spec and open the standalone prototype
  Then they can compare the exported screens, states and interactions with the reference journey
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Check the standalone export
  Given the exported HTML is open in a macOS browser
  When the person follows the reference journey
  Then the applicable screens and transitions can be judged and any gap has observable evidence
```
