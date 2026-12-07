# PL-550: The schedule strip shows a hint for each work order on hover and focus, and zooms and scrolls with edge chevrons

Enhancement
Category: UI/UX
Serves: Better tools
Changes: Backlog/plan strip

## Desired behavior

Asked by Lane, 2026-12-07, about the Plan card at the top of a feature's Backlog step (the schedule strip: play button, "Plan 11 work orders, 1 in flight, done on day 8.5", the In flight stepper, the row of numbered work-order chips, the wave row, the day axis and "Play it for a preview of the order of work. Nothing runs.").

1. Hover hints. Today only the browser's native title tooltip appears, after a few seconds. Every work-order chip, wave mark and day mark shows a styled popover at once on hover and on keyboard focus. For a chip it gives the work order's ID and full title, its estimate, its day span, what it waits on and its state. Chips cut to a number or a few letters ("5", "10 E.", "11 D") need it most. Escape dismisses it. No native title tooltip duplicates it. Reduced motion is respected. It never clips at the viewport edges at 1440, 800 and 360 px.
2. Zoom and scroll. The strip gains zoom in, zoom out and reset. Chips, waves and the day axis scale together, and the strip scrolls left and right when zoomed. At a zoom where titles fit, chips show their full titles. Left and right chevron buttons appear at the strip's edges on hover when there is more to scroll that way, stay reachable by keyboard and visible on touch, and scroll the strip. Ctrl or Cmd with the wheel, or a pinch, may zoom; a plain wheel or trackpad horizontal scroll still scrolls. Zoom may be remembered per feature in this browser only.

This improves the existing Plan strip. There is no second schedule view beside it (Lane's one-UI rule).

```gherkin
Scenario: A cut chip explains itself on hover
  Given a feature whose plan has 11 work orders and chip 5 shows only its number
  When I hover chip 5
  Then a popover shows at once with its ID, full title, estimate, day span, what it waits on and its state
```

## Desired user experience and UI

The popover is a small card in the app's popover style above the hovered or focused mark (below it when there is no room above), kept inside the viewport. Zoom controls are three small buttons (minus, a percent or Fit reset, plus) in the Plan card's header row beside the In flight stepper. When zoomed, the chip, wave and axis rows scroll together inside the card; round chevron buttons sit over the left and right edges when there is more to scroll that way. See wireframe.html.

Decided 2026-12-07 by the orchestrator for Lane (Lane may change it): zoom runs from Fit (100%) to the zoom at which every chip's whole title fits, at least 400% and at most 4000%. The buttons step through 150%, 200%, 300%, 400%, 600%, 800% and on to that most. The buttons zoom about the middle of the view, Ctrl or Cmd with the wheel about the day under the pointer. The zoom buttons sit after the In flight stepper at the right of the header, and the header wraps on a narrow screen.

Decided 2026-12-07 by the orchestrator for Lane (Lane may change it): a plain up and down wheel keeps scrolling the page, so the strip never traps it. A trackpad's sideways swipe, a tilting wheel or Shift with the wheel scroll the strip, and each chevron scrolls it by four fifths of what shows.

Decided 2026-12-07 by the orchestrator for Lane (Lane may change it): every day of the axis is a mark as wide as its day. The days are one stop for Tab, and the left and right arrow keys move between the days, between the waves and between the chips in their numbered order. Pressing a day opens the first work order running that day, as pressing a wave opens its first.

Decided 2026-12-07 by the orchestrator for Lane (Lane may change it): the hint closes when the pointer leaves its mark, unless the mark has keyboard focus, and the pointer cannot rest on the hint itself. Escape closes it and the next Escape does what the step does. The hint never animates, with or without reduced motion; the chevrons scroll smoothly unless reduced motion asks otherwise.

Decided 2026-12-07 by the orchestrator for Lane (Lane may change it): a chip's accessible name is its ID and title, and the hint's text is its description. The zoom is kept in this browser per project and feature; where the strip was scrolled to is not kept.

Decided 2026-12-07 by the orchestrator for Lane (Lane may change it): on a long plan where there is no room for every day's number, the days without a number are still marks to hover, focus and press, so a focused day keeps the focus when the strip zooms out. A wave's mark is kept from one paint to the next, as a chip's is, so a focused wave keeps the focus and its hint while a build runs.

## Definition of done

```gherkin
Scenario: Hover shows a work order's details at once
  Given a feature whose plan has 11 work orders
  When I hover a work-order chip in the Plan strip
  Then a styled popover appears without a delay
  And it shows the work order's ID, full title, estimate, day span, what it waits on and its state
  And the chip has no native title tooltip

Scenario: Keyboard focus shows the same popover
  Given the Plan strip of a feature with 11 work orders
  When I move focus to a work-order chip with Tab or the arrow keys
  Then the same popover shows for that chip
  And a screen reader hears the popover's text as the chip's description

Scenario: Wave and day marks have hints
  Given the Plan strip of a feature with 11 work orders
  When I hover or focus a wave mark or a day mark
  Then a popover says which work orders run in that wave or on that day

Scenario: Escape dismisses the popover
  Given a popover shows for a focused chip
  When I press Escape
  Then the popover closes
  And focus stays on the chip

Scenario: The popover never clips
  Given the viewport is 1440, 800 or 360 px wide
  When I hover the first chip and the last chip
  Then the whole popover is inside the viewport

Scenario: Reduced motion
  Given the system asks for reduced motion
  When a popover opens or the strip zooms or scrolls
  Then nothing animates

Scenario: Zoom in scales the strip and lets it scroll
  Given the Plan strip of a feature with 11 work orders at its default zoom
  When I press Zoom in
  Then chips, waves and the day axis grow together and stay aligned
  And the strip scrolls horizontally

Scenario: Titles show when they fit
  Given the Plan strip is zoomed in far enough for titles to fit
  Then each chip shows its full title instead of a number or cut text

Scenario: Reset returns to the fitted view
  Given the Plan strip is zoomed in
  When I press the reset control
  Then the whole plan fits the card again with no horizontal scroll

Scenario: Edge chevrons scroll the strip
  Given the Plan strip is zoomed in and scrolled to the start
  When I hover the strip
  Then a right chevron shows at its right edge and no left chevron shows
  When I press the right chevron
  Then the strip scrolls right and a left chevron shows

Scenario: Chevrons work without a mouse
  Given the Plan strip is zoomed in on a touch screen or reached by keyboard
  Then the chevrons that can scroll are visible and can be pressed or reached with Tab

Scenario: Wheel and pinch
  Given the Plan strip is zoomed in
  When I scroll sideways with a trackpad or a plain wheel
  Then the strip scrolls
  When I hold Ctrl or Cmd and turn the wheel over the strip
  Then the strip zooms instead of the page

Scenario: Zoom is remembered per feature in this browser
  Given I zoomed the Plan strip of one feature
  When I reload the page
  Then that feature's strip opens at the same zoom
  And another feature's strip opens at the default zoom

Scenario: One schedule view
  When the Backlog step shows the Plan card
  Then there is one schedule strip with these controls and no second schedule view
```
