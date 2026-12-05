# PL-130: Reloading the profile view drops focus and typed corrections

Bug
Category: Serious bugs
Parent: PL-082
Serves: Better tools
Changes: Settings/Profile

## Current behavior

Every profile action that reloads Settings > Profile (export, restore, import, accept) redraws the whole view (`src/web/js/settings/profile.js` ~668-683), so the clicked button is replaced and keyboard focus falls back to the page. The correction box keeps typed text only per drawing (~708), so any repaint clears unsaved text. Found by the PL-082 review, 2026-12-05.

## Desired behavior

After a reload, focus returns to the control that was used (or its replacement), and unsaved correction text survives a repaint.

## Definition of done

```gherkin
Scenario: Export from the keyboard
  Given the owner pressed Export to repository with the keyboard
  When the profile reloads
  Then focus is on the export button again

Scenario: Unsaved correction
  Given the owner has typed a correction without saving
  When the profile view repaints
  Then the typed text is still there
```
