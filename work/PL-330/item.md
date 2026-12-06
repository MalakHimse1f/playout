# PL-330: Trust and build trusts nothing for a settings folder too large to read

Bug
Category: UI/UX
Parent: PL-316
Serves: Better tools
Changes: Backlog/trust dialog

## Current behavior

Found by the PL-316 review (2026-12-06). A settings folder with more than 2000 files is never trusted, but the dialog still offers "Trust and build", which trusts nothing, and the dialog comes back with no explanation.

## Desired behavior

The dialog says the folder is too large to trust and what to do instead, and does not offer to trust it.

## Definition of done

```gherkin
Scenario: A huge .opencode folder
  Given a .opencode folder with 3000 files
  When the trust dialog opens
  Then it says the folder is too large to trust
  And it does not offer Trust and build for it
```
