# PL-422: A phone build's card says Ready to merge twice, and still says it when part of its tree is gone

Bug
Category: UI/UX
Parent: PL-154
Serves: Better tools
Changes: Backlog/phone builds

## Current behavior

Found by the PL-154 run and review (2026-12-06). Each ready phone-build card says Ready to merge twice, once as a tag and once as the block heading below it. The tag still says Ready to merge when part of the work tree was removed outside Playout.

## Desired behavior

The card says its state once, and the tag follows the block (for example Work tree partly removed).

## Definition of done

```gherkin
Scenario: Partly removed phone build
  Given a phone build's work tree was partly removed by hand
  When I look at its card
  Then it does not say Ready to merge
```
