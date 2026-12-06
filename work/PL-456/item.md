# PL-456: A test opens the concepts canvas and checks that the demo passes its shown screen to the spec

Enhancement
Category: Enhancements
Parent: PL-234
Serves: Better tools
Changes: flow tests

## Desired behavior

Found by the PL-234 review (2026-12-06). No test opens the concepts canvas itself, so passing the shown screen from the demo to the spec is covered only by report shots. A test opens the canvas, plays a demo tap and checks which screen the spec shows.

```gherkin
Scenario: Spec follows the demo tap
  Given the concepts canvas open on a demo with a tab-home id on two screens
  When the test taps tab-home on the first screen
  Then the spec shows the first screen's tab-home
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Canvas test runs in the suite
  Given the test suite
  When it runs
  Then a test opens the concepts canvas and checks the screen the spec shows after a demo tap
```
