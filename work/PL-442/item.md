# PL-442: The guess that a brief asks for a screen still misfires

Bug
Category: Moderate bugs
Parent: PL-219
Serves: Better tools
Changes: flow ready check

## Current behavior

Found by the PL-219 run and review (2026-12-06). Whether a brief asks for a screen is a keyword guess in `src/core/record.js`. It still has false positives such as "page views", "in the form of" and "do not add a page", and a misfire holds a truly screenless slice on "There is no layout yet".

## Desired behavior

The decisions stage or the owner can say explicitly whether the slice has a screen, and that answer wins over the guess.

## Definition of done

```gherkin
Scenario: Brief mentions page views
  Given a brief asks to count page views and no screen
  When the ready check runs
  Then the layout line passes with No screen in this slice
```
