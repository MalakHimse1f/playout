# PL-295: The Visual sample's side navigation can draw unreadable accent text

Bug
Category: Moderate bugs
Parent: PL-147
Serves: Better tools
Changes: Visual/device sample

## Current behavior

Found by the PL-147 review (2026-12-05). The Visual sample's side navigation uses the direction's accent as text on its background, and nothing checks that contrast; a light direction with a yellow accent would be unreadable there.

## Desired behavior

Accent used as text is checked for contrast against what it sits on, and the sample and validator say when it is too low.

## Definition of done

```gherkin
Scenario: Yellow accent on a light background
  Given a light direction with accent #ffd400
  When I view the Visual sample
  Then the side navigation's text is readable
  Or the direction is flagged for low contrast
```
