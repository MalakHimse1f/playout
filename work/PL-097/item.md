# PL-097: Reports request 404s when the reports package is not loaded

Bug

## Current behavior

The page asks for .../features/:f/reports and gets a 404 when the reports package is not loaded (seen in a test server's console). Found by the PL-047 run and review, 2026-12-05.

## Desired behavior

The page does not request reports when the package is absent, or the route answers with an empty list.

## Definition of done

```gherkin
Scenario: No failing reports request
  Given the reports package is not loaded
  When the user opens a feature
  Then no request fails with 404
```
