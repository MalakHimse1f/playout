# PL-554: A sideways trackpad swipe over the schedule strip's label column does not scroll the strip

Bug
Category: UI/UX
Parent: PL-550
Serves: Better tools
Changes: Backlog/plan strip

## Current behavior

Found by the PL-550 run and review (2026-12-07). With the schedule strip zoomed in, a sideways trackpad swipe over the chips, waves or days scrolls the strip, but the same swipe over the label column on the left ("wave", "day") does nothing.

## Desired behavior

A sideways swipe, a tilting wheel or Shift with the wheel over the label column scrolls the strip as it does over the rows beside it. A plain up and down wheel there still scrolls the page.

## Definition of done

```gherkin
Scenario: A sideways swipe over the labels scrolls the strip
  Given the Plan strip zoomed to 300% and scrolled to the start
  When I swipe sideways on a trackpad over the "day" label
  Then the strip scrolls sideways
```
