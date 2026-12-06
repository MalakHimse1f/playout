# PL-174: The phone toast stack can still cover the Ask card or the top bar

Bug
Category: UI/UX
Parent: PL-119
Serves: Better tools
Changes: Feature page/phone toasts

## Current behavior

Since PL-119 phone toasts and live notes share one column on every step up to 760px, but between 700 and 760px wide the Ask panel is a floating card under the top bar, not a bottom sheet, so the stack doesn't avoid it; where the top bar wraps to two rows (600px or less with a feature open) the stack starts at a fixed 58px and can overlap it; the stack's inner scroll clips the note's drop shadow; when room is short the note's text is cut off with no ellipsis; and a size-only change (a text box resized with no new content) was not seen to re-measure in headless Chrome. Found by the PL-119 run and review, 2026-12-05.

## Desired behavior

The phone stack stays clear of the floating Ask card and a wrapped top bar, and a cut-off note says it continues.

## Definition of done

```gherkin
Scenario: Wrapped top bar
  Given a feature open at 390px wide where the top bar wraps to two rows
  When a live note and a toast show
  Then both sit below the top bar
```
