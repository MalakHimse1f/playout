# PL-119: Phone toasts and notes are half-width and can stack off screen

Bug

## Current behavior

On a phone, toasts and live notes sit at left: 50% (app.css ~297, ~307), so they get about 195px and short messages wrap to 3-5 lines. Since PL-071, dropBelow (src/web/js/ui.js) places the later one below the other but never caps it to the screen, so on a short landscape phone a long note plus a toast with an action can reach the Decide panel or leave the screen; a note that grows after a toast was dropped below it jumps below the toast and leaves a gap. Found by the PL-071 run and review, 2026-12-05.

## Desired behavior

On a phone, toasts and live notes use the full width with side margins, never go past the panel or the screen bottom, and keep their order when a note's text changes.

## Definition of done

```gherkin
Scenario: Readable and on screen on a landscape phone
  Given Decide at 667 by 375 with a long live note showing
  When a toast with an action appears
  Then both are fully on screen and above the Decide panel
  And each uses the screen width minus side margins
```
