# PL-471: A failed Make a demo step keeps its Building concept label, struck through, instead of saying it failed

Bug
Category: UI/UX
Parent: PL-210
Serves: Better tools
Changes: Concepts canvas/concept actions

## Current behavior

Found by the PL-210 run and review (2026-12-06). When Make a demo fails, its step in the concept's list keeps the label "Building concept 1: ... as a clickable demo", struck through.

## Desired behavior

The failed step says it failed, for example "Could not build concept 1 as a clickable demo".

## Definition of done

```gherkin
Scenario: Make a demo fails
  Given Make a demo on concept 1 fails
  When the concept's list shows the run
  Then its last step says the demo could not be built
  And no step reads "Building concept 1"
```
