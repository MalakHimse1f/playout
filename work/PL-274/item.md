# PL-274: A layout problem that counts list items looks new when the list grows

Bug
Category: Minor bugs
Parent: PL-129
Serves: Better tools
Changes: flow layout check

## Current behavior

Found by the PL-129 run (2026-12-05). Some layout problems name a count in their message, such as "is an index into items, 0 to N" for a tab bar's or segmented control's `active`. When a redraw adds an item to that list, the message changes, so the old problem looks new and the redraw is sent back.

## Desired behavior

An existing problem is recognized as the same problem when only the count in its message changed.

## Definition of done

```gherkin
Scenario: A tab is added
  Given a tab bar already has an active index problem
  When a redraw adds a tab and adds no problem
  Then the redraw is not sent back
```
