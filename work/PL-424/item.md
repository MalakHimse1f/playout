# PL-424: The phone-build list has no list role and its card headings skip a level

Bug
Category: Minor bugs
Parent: PL-154
Serves: Better tools
Changes: Backlog/phone builds

## Current behavior

Found by the PL-154 run and review (2026-12-06). The `aria-label` on the `div.pj-pbs` list has no role, so screen readers ignore it, and the cards' h2 headings sit under an h3.

## Desired behavior

The list has a role (or is a real list) so its label is read, and card headings follow the page's heading order.

## Definition of done

```gherkin
Scenario: Screen reader on the phone-build list
  Given two phone builds are listed
  When a screen reader reaches them
  Then it announces Builds from the phone, a list of 2, with headings one level below the section's
```
