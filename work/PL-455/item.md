# PL-455: After a demo tap on a shared id the selection outline lands on the next screen

Bug
Category: UI/UX
Parent: PL-234
Serves: Better tools
Changes: Concepts canvas/selection ring

## Current behavior

Found by the PL-234 review (2026-12-06). After a demo tap on a data-el id that several screens share, such as tab-home, the spec shows the screen the tap was made on, but the selection outline lands on the same id on the next screen.

## Desired behavior

The selection outline and the spec name the same element on the same screen.

## Definition of done

```gherkin
Scenario: Tap on a shared tab id
  Given a demo where Settings and Ledger both have tab-home
  When a person taps tab-home on Settings
  Then the spec shows Settings' tab-home
  And the selection outline is on Settings' tab-home
```
