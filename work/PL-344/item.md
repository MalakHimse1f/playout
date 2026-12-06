# PL-344: A long merge refusal is squeezed into the dialog footer beside the buttons

Bug
Category: UI/UX
Parent: PL-152
Serves: Better tools
Changes: Backlog/merge and discard dialogs

## Current behavior

Found by the PL-152 run and review (2026-12-06). A long merge refusal sits in the Merge back dialog's footer next to the buttons, three lines deep at 800 px and worse at 360 px.

## Desired behavior

The refusal shows as a message block in the dialog body above the buttons, still announced, and nothing is clipped at 1440, 800 and 360 px.

## Definition of done

```gherkin
Scenario: Long refusal at 360 px
  Given a merge back stopped with a refusal naming two repositories
  When the dialog shows it at 360 px wide
  Then the message is in the body above the buttons and fully readable
```
