# PL-472: Make a demo renders the same stored screens again on every repair

Enhancement
Category: Enhancements
Parent: PL-210
Serves: Better tools
Changes: flow Make a demo

## Desired behavior

Found by the PL-210 review (2026-12-06). Make a demo renders the same stored screens in the page-size check on every try and repair, up to 3 browser launches per ask. The render check's result is kept for screens that have not changed, so each screen is rendered once.

```gherkin
Scenario: Repair reuses the screens' result
  Given Make a demo on a concept whose screens have an on... attribute
  When its first reply is sent back for a tap problem
  Then the repaired reply is checked without rendering the screens again
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: One render per screen
  Given Make a demo that needs a repair
  When the run ends
  Then each stored screen was rendered by the page-size check at most once
```
