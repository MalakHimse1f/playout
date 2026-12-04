# PL-004: Copy draft gives no feedback when clipboard access is blocked

Bug

## Current behavior

If the browser blocks clipboard access, Copy draft selects the reply without telling the user the clipboard was unchanged.

## Desired behavior

Tell the user how to copy the selected text manually when clipboard access is blocked.

## Definition of done

```gherkin
Scenario: Clipboard blocked
  Given a closed discussion has an unsent reply and clipboard access is blocked
  When the user presses Copy draft
  Then the full draft is selected and the user is told to copy it manually

Scenario: Clipboard available
  Given the browser permits clipboard writes
  When the user presses Copy draft
  Then the clipboard contains the reply and Playout confirms the copy
```
