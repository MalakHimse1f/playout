# PL-614: The Owner's backing and departure approvals overwrite a teammate's, and custom backing roles can still show as missing after the Owner settles

Bug
Category: Moderate bugs
Parent: PL-612
Serves: Better tools
Changes: Decide/comment thread

## Current behavior

Found by the review of PR #11, the PL-612 Owner seat (2026-12-10). Backing in the Owner seat writes the Owner's backing for both product and engineering, and replaces whatever a teammate had backed without a word. Approving a departure as Owner does the same to approvals already given. After the Owner settles a comment that needs a custom backing role (design, qa), the role's backing can still show as missing on the thread.

## Desired behavior

When the Owner's act replaces a teammate's backing or approval, the record keeps the teammate's earlier backing or approval as history, and the thread says the Owner decided over it. No custom backing role shows as missing after the Owner settles.

## Definition of done

```gherkin
Scenario: Owner decides over a teammate
  Given an engineer backed version 1
  When the Owner picks version 2
  Then the thread shows the engineer backed version 1 and the Owner settled on version 2

Scenario: Custom role after an Owner settle
  Given a comment needs design backing
  When the Owner settles it
  Then no role is shown as missing
```
