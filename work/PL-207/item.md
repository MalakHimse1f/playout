# PL-207: Scroll behaviors ignore reduced motion and leave a hidden button clickable

Bug

## Current behavior

Since PL-195: a parallax layer still moves with reduced motion on (`src/web/css/wire.css` ~893); a floating button hidden on scroll can still be clicked and focused in the prototype (~891); the "hides on scroll" marker beside the floating button is tiny and crowds the tab bar (~870); a `nav` behavior on a wide screen with panes is refused (`src/core/validate.js` ~346); the spec gives the stated collapse distance while a taller drawn part plays over a longer one; the check accepts sticky, collapse and parallax on nav or tabs, where they mean nothing; the old-records test only checks for no marker; `test/runner/claude.test.js` "claude timeout kills the whole process tree" is flaky on Windows under load. Found by the PL-195 run and review, 2026-12-05.

## Desired behavior

Reduced motion stops parallax; a hidden button is not clickable or focusable; markers are legible and clear of bars; pane navs accept behaviors; the spec states the drawn distance; bars accept only hide/show on scroll; old records draw byte-identical to before.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): the spec states the drawn collapse distance from the browser layout check, which now also measures how tall each collapsing part is drawn (`studio.check.drawn`). When the drawing stands taller than `from`, the spec says "Start: 320 pt tall as drawn (stated 280 pt)" and the distance from that height; before the check has run, the stated numbers stand. The alternative, playing the collapse over the stated distance whatever the drawn height, would open a gap under the part as it shrinks faster than the content scrolls.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): a part hidden on scroll, or not yet shown by show-on-scroll, is `visibility: hidden` in wire.css rather than `inert` or `aria-hidden` set by script. It takes no clicks, no focus and leaves the accessibility tree, the same in Layout and the prototype, with no state for the player to keep in step. A hiding part turns hidden after its slide (a delayed visibility transition), and at once with reduced motion. The player only marks a show-on-scroll part `data-wf-shown` once the content passes `at`.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): with reduced motion a parallax layer has no transform, so it scrolls with the content like any other part. With panes, a `nav` behavior moves the first pane's nav, as a repeated part draws its behavior on its first occurrence. A bar (`nav`, `tabs`) is refused any kind but hide-on-scroll and show-on-scroll; old records that drew one keep drawing it.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): the old-records test compares hashes of 448 frames (every device and pose, with and without the floating button) drawn by the code just before PL-195, kept in `test/core/fixtures/frames-before-pl195.json`. A later change that means to redraw old records updates that file and says so. The markers are 13 pt and darker; a floating button's marker stands above it, clear of the tab bar; a marker no longer falls into the flow of an image beside its label.

## Definition of done

```gherkin
Scenario: Reduced motion
  Given a layout with a parallax layer and reduced motion on
  When I scroll the prototype
  Then the layer does not move
```
