# PL-304: The concept toast offers Undo without checking the viewer is the owner

Bug
Category: Minor bugs
Parent: PL-202
Serves: Better tools
Changes: Concepts/change toast

## Current behavior

Found by the PL-202 review (2026-12-05). The "Concept updated" toast's Undo does not check `owner()`, while Ask's Undo does. The server still refuses Undo for anyone not permitted, so this is not a security hole, but a visitor can be shown a button that only fails.

## Desired behavior

The toast shows Undo only to people allowed to undo, by the same check Ask uses.

## Definition of done

```gherkin
Scenario: A visitor sees a concept change land
  Given a visitor watches a concept while the owner changes it
  When the Concept updated toast shows
  Then it offers no Undo
```
