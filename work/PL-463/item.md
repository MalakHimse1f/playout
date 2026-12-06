# PL-463: A test covers the setup page following the running setup job from the reply

Enhancement
Category: Enhancements
Parent: PL-397
Serves: Better tools
Changes: flow tests

## Desired behavior

Found by the PL-397 review (2026-12-06). The setup page in src/web/js/settings/setup.js now finds the running setup job from the refusal's reply instead of the message text, but no test covers that path. A test sends a setup while one is running and checks the page follows the running job.

```gherkin
Scenario: Setup follows the running job
  Given a setup job is running for the project
  When the setup page sends another setup and is refused
  Then the page follows the running setup job
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Setup refusal test runs in the suite
  Given the test suite
  When it runs
  Then a test checks the setup page follows the running setup job named in a refusal
```
