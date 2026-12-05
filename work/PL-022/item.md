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

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the Playbook's own checks now count as things that hold the playout.json save, the same as every other section's (the server already refuses such a save). So the Settings menu shows the existing yellow "Needs a change before you can save" dot on Playbook, the Save button is held, and the save bar lists the Playbook message with "Show me" next to the Playbook's own list. The message therefore shows twice on the page, once in each list.

## Definition of done

```gherkin
Scenario: Clear the blocking state
  Given the Playbook entry is marked because an input blocks saving
  When the user corrects the last blocking input
  Then the marker clears and saving is available
```
