# PL-387: Focus is lost after Link and Unlink, and the chooser opens on its Link button

Bug
Category: UI/UX
Parent: PL-172
Serves: Better tools
Changes: Decide/question link chooser

## Current behavior

Found by the PL-172 run and review (2026-12-06). After Link and after Unlink keyboard focus falls to the page body (also with PL-109 backlog links). The chooser opens with focus on Link, not on the picked option, so the arrow keys do nothing until the person tabs back to it.

## Desired behavior

The chooser opens with focus on the picked option, and after Link or Unlink focus lands on the decision's link row.

## Definition of done

```gherkin
Scenario: Keyboard user links a decision
  Given I open the link chooser with the keyboard
  When it opens
  Then focus is on the picked option and arrow keys move it
  And after Link, focus is on the decision's link row
```
