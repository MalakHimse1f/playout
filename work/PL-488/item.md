# PL-488: A test covers another popover closing the Agent activity panel

Enhancement
Category: Enhancements
Parent: PL-238
Serves: Better tools
Changes: flow tests

## Desired behavior

Found by the PL-238 run and review (2026-12-06). Opening another popover, such as Ask or Share, closes the Agent activity panel and resets the control's aria-expanded through popover()'s onClose hook, but no test covers that path. A test opens the panel, opens another popover, and checks the panel is closed and the control reports aria-expanded false.

```gherkin
Scenario: Another popover closes Agent activity
  Given the Agent activity panel is open
  When another popover opens
  Then the panel is closed
  And the Agent activity control reports aria-expanded false
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Popover handover test runs in the suite
  Given the test suite
  When it runs
  Then a test checks that opening another popover closes Agent activity and resets its aria-expanded
```
