# PL-195: Layouts can show scroll and motion behavior: collapsing heroes, hide-on-scroll bars, floating buttons, parallax

Enhancement

## Desired behavior

Asked by Lane, 2026-12-05 10:15 (stylized layouts; UI research and refactor; send refactor to backlog). Built on the Windows desktop (DESKTOP-AM157V8) and merged back on the Mac.

Layouts stay grayscale wireframes, but they are no longer only a clean static grid. A wireframe can say how parts behave as the person scrolls or acts: a hero that shrinks on scroll into a compact top bar, a profile header that collapses, a top bar or floating button that hides on scroll down and shows on scroll up, sticky sections, elements that show or hide, shrink or grow, and parallax layers. Each behavior is part of the layout data (a small set of named behaviors with their trigger and from/to states, e.g. `collapse-on-scroll` from 280pt to 64pt), drawn as a still with a quiet behavior marker, and playable: in Layout and in the Spec prototype, scrolling the device plays the behavior. The layout agents know the behaviors and use them where an app of this kind normally would. The written spec describes each behavior so a builder can make it exactly.

```gherkin
Scenario: Collapsing hero
  Given a layout whose hero has the behavior "collapse on scroll" from 280 to 64 points
  When I scroll the device in Layout
  Then the hero shrinks into a compact top bar as I scroll
```

## Desired user experience and UI

In Layout, an element with a behavior carries a small marker (a curved arrow glyph and a short label such as "shrinks on scroll"). Selecting it shows the behavior in the inspector: trigger (scroll down, scroll up, tap), from and to states, distance. A **Scroll** scrub control under the device (or scrolling inside the device) plays it. Still frames for the start and end states can be shown side by side. Grayscale only, as today. See wireframe.html.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): behaviors are a screen-level list in the drawn screen, `behaviors: [{ part, kind, from?, to?, at?, rate? }]`, keyed by part id like `notes`, so one list covers body parts, the navigation bar (`nav`), the tab bar (`tabs`) and library patterns such as the floating button (`fab`). Five kinds: collapse-on-scroll, hide-on-scroll, show-on-scroll, sticky, parallax; the trigger follows from the kind (scroll down, reversed on scroll up), so a tap trigger is left for later. Layout puts a Scroll slider under each frame that has behaviors, and the wheel scrubs only over the selected frame, so the canvas still scrolls and pans as before. Start and end stills side by side are left out: the slider shows both ends.

## Definition of done

```gherkin
Scenario: Collapsing hero
  Given a layout whose hero has the behavior "collapse on scroll" from 280 to 64 points
  When I scroll the device in Layout
  Then the hero shrinks into a compact top bar as I scroll

Scenario: Hide on scroll
  Given a floating button with "hide on scroll down, show on scroll up"
  When I scroll down then up in the Spec prototype
  Then the button hides, then shows again

Scenario: Spec describes behavior
  When the spec is written for a layout with behaviors
  Then each behavior is described with its trigger and start and end states

Scenario: Agents use behaviors
  Given a brief for a profile screen
  When Layout draws it
  Then the profile header may use a collapse-on-scroll behavior, and it is stored in the layout data
```
