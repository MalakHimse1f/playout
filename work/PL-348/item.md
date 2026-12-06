# PL-348: After a refusal in a dialog, focus drops to the page and Tab leaves the dialog

Bug
Category: UI/UX
Parent: PL-152
Serves: Better tools
Changes: All screens/dialogs

## Current behavior

Found by the PL-152 run and review (2026-12-06). In `dialog()` in `src/web/js/ui.js`, the busy state disables the focused button, so after a refusal focus drops to the page body and Tab then leaves the dialog. It matters more since PL-152 keeps the Merge back dialog open with new facts.

## Desired behavior

After a busy dialog action ends, focus returns to the button that started it (or the dialog), and stays trapped in the dialog.

## Definition of done

```gherkin
Scenario: Keyboard user after a refusal
  Given the owner pressed Merge back with the keyboard and it was refused
  When the refusal shows
  Then focus is on Merge back and Tab stays inside the dialog
```
