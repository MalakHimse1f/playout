# PL-321: Screen readers announce only the trust dialog's title

Bug
Category: UI/UX
Parent: PL-148
Serves: Better tools
Changes: Backlog/trust dialog

## Current behavior

Found by the PL-148 review (2026-12-06). The trust dialog has no `aria-describedby`, so screen readers announce only its title, not the commands it asks about.

## Desired behavior

Opening the dialog announces what it asks and the commands to trust.

## Definition of done

```gherkin
Scenario: Screen reader opens the trust dialog
  Given a build needs two untrusted commands
  When the trust dialog opens
  Then a screen reader reads its question and the two commands
```
