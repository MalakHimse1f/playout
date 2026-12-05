# PL-207: Scroll behaviors ignore reduced motion and leave a hidden button clickable

Bug

## Current behavior

Since PL-195: a parallax layer still moves with reduced motion on (`src/web/css/wire.css` ~893); a floating button hidden on scroll can still be clicked and focused in the prototype (~891); the "hides on scroll" marker beside the floating button is tiny and crowds the tab bar (~870); a `nav` behavior on a wide screen with panes is refused (`src/core/validate.js` ~346); the spec gives the stated collapse distance while a taller drawn part plays over a longer one; the check accepts sticky, collapse and parallax on nav or tabs, where they mean nothing; the old-records test only checks for no marker; `test/runner/claude.test.js` "claude timeout kills the whole process tree" is flaky on Windows under load. Found by the PL-195 run and review, 2026-12-05.

## Desired behavior

Reduced motion stops parallax; a hidden button is not clickable or focusable; markers are legible and clear of bars; pane navs accept behaviors; the spec states the drawn distance; bars accept only hide/show on scroll; old records draw byte-identical to before.

## Definition of done

```gherkin
Scenario: Reduced motion
  Given a layout with a parallax layer and reduced motion on
  When I scroll the prototype
  Then the layer does not move
```
