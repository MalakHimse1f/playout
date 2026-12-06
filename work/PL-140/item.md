# PL-140: Confirm dialogs focus the destructive button

Bug
Category: UI/UX
Parent: PL-087
Serves: Better tools
Changes: All screens/confirm dialogs

## Current behavior

`dialog()` in `src/web/js/ui.js` (~345) focuses its last button, which on destructive confirms (e.g. PL-087's "Propose new directions") is the action itself, so a second Enter or Space confirms it. Every confirm dialog does the same. Found by the PL-087 review, 2026-12-05. The PL-143 review (2026-12-05) found the same in the dialog that rewrites an older `.playout/.gitignore`: focus starts on Update .gitignore, so Enter writes the file, a change that needs consent.

## Desired behavior

Destructive confirms, and confirms that write a file only on consent, open with focus on the cancel button.

## Definition of done

```gherkin
Scenario: Keyboard user opens a destructive confirm
  Given a confirm dialog's action clears or deletes something
  When it opens
  Then focus is on the cancel button, and Enter does not clear anything
```
