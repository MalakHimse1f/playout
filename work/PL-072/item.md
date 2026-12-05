# PL-072: Toasts cover the Ask sheet on a phone

Bug

## Current behavior

On a phone, the Ask panel is a bottom sheet (ask.js ~283, assist.css ~336) at z-index 40. Toasts sit at z-index 60 near the bottom, so they cover the sheet's input and buttons. Found by the PL-016 review, 2026-12-04.

## Desired behavior

While the Ask sheet is open on a phone, toasts leave its input and buttons visible and usable.

## Definition of done

```gherkin
Scenario: Toast with the Ask sheet open
  Given the Ask sheet is open at phone width
  When a toast with or without an action appears
  Then the sheet's input and buttons stay visible and operable
```
