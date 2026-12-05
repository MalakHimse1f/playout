# PL-119: Phone toasts and notes are half-width and can stack off screen

Bug

## Current behavior

On a phone, toasts and live notes sit at left: 50% (app.css ~297, ~307), so they get about 195px and short messages wrap to 3-5 lines. Since PL-071, dropBelow (src/web/js/ui.js) places the later one below the other but never caps it to the screen, so on a short landscape phone a long note plus a toast with an action can reach the Decide panel or leave the screen; a note that grows after a toast was dropped below it jumps below the toast and leaves a gap. Since PL-072, toasts lift above an open Ask sheet, but in Decide with a live note showing, dropBelow undoes the lift and the toast (or a note shown after it) lands on the sheet's header; and a toast is placed once, so if the sheet opens or grows while it shows, it can cover the sheet. Found by the PL-071 and PL-072 runs and reviews, 2026-12-05.

## Desired behavior

On a phone, toasts and live notes share one stack that uses the full width with side margins, stays clear of the Ask sheet and the Decide panel, never leaves the screen, and re-places itself when a note or the sheet changes.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the shared stack applies only in Decide on a phone, where both come down from the top; on other phone steps toasts stay at the bottom (with their lift above actions and the Ask sheet) and notes at the top, both now full width. In the stack the live note is always above the toast, whichever showed first. When an Ask sheet leaves less than 48px of room, the stack keeps 48px and sits over the sheet's header.

## Definition of done

```gherkin
Scenario: Readable and on screen on a landscape phone
  Given Decide at 667 by 375 with a long live note showing
  When a toast with an action appears
  Then both are fully on screen and above the Decide panel
  And each uses the screen width minus side margins
```
