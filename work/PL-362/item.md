# PL-362: Opening a question file from Decide's note drops keyboard focus

Bug
Category: UI/UX
Parent: PL-168
Serves: Better tools
Changes: Decide/linked questions

## Current behavior

Found by the PL-168 run and review (2026-12-06). After the open-file button in Decide's note opens the question file's card, keyboard focus drops to the page body.

## Desired behavior

Focus moves to the opened card, and back to the button when it closes.

## Definition of done

```gherkin
Scenario: Keyboard user opens the file
  Given Decide's note about D-01 has focus on its open-file button
  When I press Enter
  Then focus is in D-01's card
```
