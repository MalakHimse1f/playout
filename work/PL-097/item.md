# PL-097: Reports request 404s when the reports package is not loaded

Bug

## Current behavior

The page asks for .../features/:f/reports and gets a 404 when the reports package is not loaded (seen in a test server's console). Found by the PL-047 run and review, 2026-12-05.

## Desired behavior

The page does not request reports when the package is absent, or the route answers with an empty list.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the page does not ask. `GET /api/me` now names the packages the server loaded (`packages`), and the Backlog's reports code skips the reports route when `reports` is not among them; a server that names no packages is asked as before. An empty-list answer was not chosen because the route belongs to the reports package, and the core server would have to know one package's routes; no other optional package answers for itself when absent.

## Definition of done

```gherkin
Scenario: No failing reports request
  Given the reports package is not loaded
  When the user opens a feature
  Then no request fails with 404
```
