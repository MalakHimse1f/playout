# PL-285: One order that fails to render breaks a feature's whole report list

Bug
Category: Moderate bugs
Parent: PL-138
Serves: Better tools
Changes: Backlog/reports

## Current behavior

Found by the PL-138 review (2026-12-05). Report matching now renders each order. If anything in `renderOrder` throws (for example an extension section), the whole report list for that feature fails, not only that order's reports.

## Desired behavior

When an order cannot be rendered, its reports fall back to the order's kept lines and every other report still shows.

## Definition of done

```gherkin
Scenario: An order whose extension section throws
  Given one order's extension section fails to render
  When I open the feature's reports
  Then the other orders' reports show
  And that order's reports are matched against its kept lines
```
