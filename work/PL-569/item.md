# PL-569: Each autopilot tool shows its last result

Enhancement
Category: Enhancements
Parent: PL-200
Serves: Better tools
Changes: Concept/Brief autopilot tools

## Desired behavior

Found by the PL-200 run and review of PR #4 (2026-12-08). The autopilot tools list says nothing about how a tool fared the last time a run used it. Each turned-on tool shows its last result: worked, empty, blocked or unavailable, with when.

```gherkin
Scenario: Last result after a run
  Given Tavily was connected for the last autopilot run and returned pages
  When the owner opens the autopilot tools
  Then the search tool row says Worked with the run's date
```

## Desired user experience and UI

The tool row carries a small result label after its switch: Worked, Empty, Blocked or Unavailable, and the date of the run. A tool never used says Not used yet. See wireframe.html.

## Definition of done

```gherkin
Scenario: Result per tool
  Given an autopilot run used two tools and one of them was unavailable
  When the owner opens the autopilot tools
  Then one row says Worked and the other says Unavailable, each with the run's date

Scenario: Never used
  Given a tool that no run has used
  When the owner opens the autopilot tools
  Then its row says Not used yet
```
