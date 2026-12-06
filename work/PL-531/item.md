# PL-531: At 360 px the Updated pill covers the page heading

Bug
Category: UI/UX
Parent: PL-528
Serves: Better tools
Changes: All screens/updated pill

## Current behavior

Found by the PL-528 run and review (2026-12-06). At 360 px the transient "Updated" pill sits over the page heading while it shows, so the heading cannot be read.

## Desired behavior

At 360 px the "Updated" pill shows where it covers no heading or control, and the heading stays readable while it shows.

## Definition of done

```gherkin
Scenario: The Updated pill leaves the heading readable at 360 px
  Given the window is 360 px wide
  When the page refreshes and shows the "Updated" pill
  Then the pill does not overlap the page heading
```
