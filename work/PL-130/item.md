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

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): when a reload removes the control that was used (Apply profile revision, whose proposal card goes away once published), focus goes to the "Project profile" section heading, so the next Tab continues inside the profile view. After a correction is sent, focus goes back to the "Suggest ..." link that opened it.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): an unsent correction is kept per entry while Settings stays on the same project, including when its form is hidden with "Hide change form" and reopened. Cancel and a successful send discard it; switching project discards all of them. Drafts are not kept across a page reload.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): closing any dialog gives focus back to the control that opened it, or to the control a repaint put in its place (matched by `data-k`, the rule the shared repaint already uses). This lives in the shared dialog, so dialogs opened from other views get the same fix.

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
