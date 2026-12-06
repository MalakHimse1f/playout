# PL-473: The page-size render check always uses a 402x874 frame, so a size set for another device width is missed

Bug
Category: Minor bugs
Parent: PL-210
Serves: Better tools
Changes: flow concept checks

## Current behavior

Found by the PL-210 run and review (2026-12-06). The page-size render check shows each screen in a 402x874 frame whatever the concept's device. A size set inside a media query for another width, such as a tablet's, is missed.

## Desired behavior

The render check uses the frame size of the concept's device.

## Definition of done

```gherkin
Scenario: Tablet size in a media query
  Given a tablet concept whose screen sets body height to 2000px inside a media query for widths of 700px and up
  When Playout checks the reply
  Then the reply is sent back with "the prototype sets the page size"
```
