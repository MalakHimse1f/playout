# PL-437: A link inside a wireframe can load another site inside the reader

Bug
Category: Minor bugs
Parent: PL-206
Serves: Better tools
Changes: Project page/backlog list

## Current behavior

Found by the PL-206 run and review (2026-12-06). The wireframe frame in the item reader keeps scripts off, but a link inside the wireframe can still navigate the frame to another site.

## Desired behavior

Links inside a wireframe open nothing, or open in a new tab outside the frame.

## Definition of done

```gherkin
Scenario: Click a link in a wireframe
  Given a wireframe contains a link to another site
  When I click it in the reader
  Then the frame still shows the wireframe
```
