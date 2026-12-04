# PL-022: Mark the Playbook section when a save is blocked

Enhancement

## Desired behavior

```gherkin
Scenario: Find a blocked section
  Given a Playbook setting blocks saving
  When the user scans the Settings menu
  Then the Playbook entry points to the blocked section
```

## Desired user experience and UI

The Playbook entry indicates that it needs attention. Inside the section, the existing field messages explain what to correct.

## Definition of done

```gherkin
Scenario: Clear the blocking state,the Playbook entry is marked because an input blocks saving,the user corrects the last blocking input,the marker clears and saving is available
  Given undefined
  When undefined
  Then undefined
```
