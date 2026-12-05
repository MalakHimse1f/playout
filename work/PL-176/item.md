# PL-176: Small buttons are under the touch size outside the Backlog sheet

Bug
Category: UI/UX
Parent: PL-121
Serves: Better tools
Changes: Backlog/sheet buttons

## Current behavior

Since PL-121 the Backlog detail sheet's footer buttons are 44px on touch screens, but the Backlog summary sheet's two-button footer (no `.bl-detail`) and `.btn.sm` buttons elsewhere (`app.css`) are still 34px; on a 320x568 touch screen the detail sheet's small row still takes two lines for open and held items, and the taller footer leaves 26px for content above it (`src/web/css/backlog.css` ~164); the touch test covers only the open item's buttons. The 44px is a literal because tokens.css has no touch-size token. Found by the PL-121 run and review, 2026-12-05.

## Desired behavior

Every button is at least 44px on touch screens, from one touch-size token, and the Backlog sheet stays usable at 320px.

## Definition of done

```gherkin
Scenario: Summary sheet footer on a phone
  Given the Backlog summary sheet open on a 375px touch screen
  When the user looks at the footer
  Then every button is at least 44px tall
```
