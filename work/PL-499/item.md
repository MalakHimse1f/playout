# PL-499: After a demo tap opens another screen, the spec follows the screen now shown

Enhancement
Category: Enhancements
Parent: PL-234
Serves: Better tools
Changes: Concepts canvas/spec panel

## Desired behavior

Found by the end-to-end check of Make a demo with a real agent (2026-12-06). After a demo tap that opens another screen, the spec stays on the screen the tap was made on until something on the new screen is tapped. The spec could follow the screen now shown, so the demo and the spec always talk about the same screen.

```gherkin
Scenario: The spec follows the screen a tap opens
  Given the demo shows Home and the spec shows Home
  When the person taps "Add" and the demo opens Add entry
  Then the spec shows Add entry
```

## Desired user experience and UI

When a demo tap opens another screen, the spec panel switches to that screen's spec at once, headed by its name, with nothing selected on it. The tapped element stays named in a short line under the heading ("Opened from Add on Home"). See wireframe.html.

## Definition of done

```gherkin
Scenario: Spec heading follows the new screen
  Given the demo shows Home and the spec shows Home
  When the person taps "Add" and the demo opens Add entry
  Then the spec panel is headed "Add entry"
  And it says "Opened from Add on Home"

Scenario: A tap that stays on the screen keeps the spec there
  Given the demo shows Home and the spec shows Home
  When the person taps a control that does not open another screen
  Then the spec still shows Home
```
