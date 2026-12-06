# PL-450: The settings base test doubles the drive letter on Windows and always fails there

Bug
Category: Minor bugs
Parent: PL-234
Serves: Better tools
Changes: flow tests

## Current behavior

Found by the PL-234 review (2026-12-06). test/web/settings-base.test.js builds a path such as `C:\C:\...` on Windows, so it fails on every Windows run whatever the code does.

## Desired behavior

The test builds its paths the same way on every platform and passes on Windows when the code is right.

## Definition of done

```gherkin
Scenario: Settings base test on Windows
  Given a Windows machine
  When test/web/settings-base.test.js runs
  Then no path it builds names the drive twice
  And the test passes
```
