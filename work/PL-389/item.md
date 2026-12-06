# PL-389: At 360 px the Linked to read-only view text wraps in a narrow column

Bug
Category: UI/UX
Parent: PL-172
Serves: Better tools
Changes: Decide/linked questions

## Current behavior

Found by the PL-172 run and review (2026-12-06). At 360 px wide the "Linked to ... read-only view" text wraps in a narrow column beside its Open and Unlink buttons.

## Desired behavior

At narrow widths the buttons go below the text, which uses the full width.

## Definition of done

```gherkin
Scenario: Linked decision on a phone
  Given a decision is linked as a read-only view
  When I view it at 360 px
  Then the Linked to text uses the full width and the buttons sit below it
```
