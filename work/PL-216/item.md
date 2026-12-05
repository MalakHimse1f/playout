# PL-216: One place that shows everything agents are working on

Enhancement

## Desired behavior

Lane, 2026-12-05: "a consistent UI/UX that shows anything agents are working on. In this 'building concept' for example, the tab itself shows that the agent is working. All agent status should be shown in a single place. capable of showing multiple items, and with buttons to take the user to the UI where the work will show up."

Today each step shows its own agent progress in its own way (a concept tab's "Building concept 2", autopilot's live list, Ask's per-element "working…", Make it work's lock, refactor research, layout and build runs). Playout gets one Agent activity place, reachable from every page, that lists every running and just-finished agent job in this Playout across projects and features: what it is doing in plain words, which project and feature, how long it has run, its current step, and Stop where the job can stop. Each entry has a button that opens the page where its result will show up. The local indicators stay but use the same small shared "working" pattern, so agent work looks the same everywhere.

```gherkin
Scenario: Two agents at once
  Given autopilot is drawing concepts for "what-if first" and a refactor research runs for "Pennywise"
  When I open Agent activity from any page
  Then I see both jobs with their project, feature, current step and time running
  And each has a button that opens the page where its result will show up
```

## Desired user experience and UI

The top bar gets an activity button next to Ask: a quiet icon that turns into a small spinner with a count while agents work, and shows a dot when something finished or failed since you last looked. It opens a panel (a popover on desktop, a sheet on a phone) listing jobs, running first, then the last few finished or failed with their outcome. Each row: what the agent is doing ("Building concept 2: Ledger"), project / feature, current step and elapsed time, a thin progress line when steps are known, Stop (owner only), and Open (goes to the concepts canvas, the board, the layout, etc.). Empty state: "No agents are working." Status uses Playout's tokens and the same spinner as the local indicators. See wireframe.html.

## Definition of done

```gherkin
Scenario: Running jobs from any page
  Given an agent job is running for a feature
  When I open Agent activity on the home page
  Then the job is listed with its project, feature, current step and elapsed time

Scenario: Open takes me to the work
  Given autopilot is building concepts
  When I select Open on its row
  Then the concepts canvas of that feature opens

Scenario: Stop from the list
  Given I own the project and a job that can stop is running
  When I select Stop on its row
  Then the job stops and the row shows it as stopped

Scenario: Finished work is noticed
  Given a job finished while I was on another page
  When I look at the top bar
  Then the activity button shows a dot until I open the panel

Scenario: Same indicator everywhere
  Given a concept tab, an Ask change and a refactor run are working
  When I look at each of them
  Then each uses the shared working indicator

Scenario: Visitors
  Given I am a visitor
  When I open Agent activity
  Then I see the jobs without Stop
```
