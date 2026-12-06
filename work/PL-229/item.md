# PL-229: Agent activity is two UIs for one thing, Stop runs off the edge, and loose ends remain

Bug
Category: UI/UX
Parent: PL-216
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Lane, 2026-12-05: "the unified UI showing what agents are working overflows. The 'Stop' runs off the edge. Also we've made it into a status line + an additional button with a popover. It should be a single UI with a popover, not multiple UIs for the same information."

- A feature page's top bar shows the job strip (`jobStrip` in src/web/js/frame.js: title, live line, elapsed, Stop) and, next to it, the PL-216 Agent activity button (src/web/js/activity.js) whose popover lists the same jobs again with their own Stop.
- Stop is cut off at the edge (the strip is capped at 440px with overflow hidden, and the bar runs out of room).
- From the PL-216 review: phone-started backlog builds have no Stop in the list; the sheet closes on any window resize (a phone's address bar); rows are built separately for every open page; the dot lights for endings you watched on their own page; a job with no stage line shows "Starting" for its whole run; in-flight backlog rows and timeline bars still shimmer, and Ask's "Sending" uses the old three-dot pulse.

## Desired behavior

One Agent activity control in the top bar, on every page, and nothing else that repeats it. The job strip goes away. The control itself is the status line: while one agent works it shows the shared spinner, a short title of the job that matters most here (the current feature's job first) and its elapsed time, truncating with an ellipsis; with more jobs it adds a count; when idle it is a quiet icon; a dot marks an ending you have not seen. It never pushes anything off the bar: as the bar narrows the text shrinks away until only the spinner and count remain. Selecting it opens the one popover (a sheet on a phone) that holds everything the strip had: each job's title, project and feature, live line, elapsed, tokens and time when done, the reason when it failed, and Stop, Open, Run again and Dismiss as they apply. No button is ever clipped at any width from 320px up. The PL-216 review's loose ends above are fixed too.

## Definition of done

```gherkin
Scenario: One control, no strip
  Given an agent is building concepts for the feature I am on
  When I look at the top bar
  Then I see one Agent activity control with the job's title and elapsed time
  And there is no separate job strip

Scenario: Everything is in the popover
  Given a run is going on the feature I am on
  When I open Agent activity
  Then its row shows the live line, elapsed time, Stop and Open

Scenario: Nothing runs off the edge
  Given two agents are working and the window is 800px wide
  When I open Agent activity
  Then every row's Stop and Open buttons are fully visible
  And the top bar has no clipped or overlapping controls

Scenario: Narrow bar
  Given an agent is working and the window is 360px wide
  When I look at the top bar
  Then the control shows the spinner and count without pushing other controls off

Scenario: A failed run
  Given a run failed on the feature I am on
  When I open Agent activity
  Then its row says why and offers Run again where the same run can start again

Scenario: Stop a phone build
  Given I own the project and a backlog build started from the phone is running
  When I select Stop on its row
  Then the build stops and the row shows it as stopped

Scenario: Sheet survives the address bar
  Given the Agent activity sheet is open on a phone
  When the address bar hides and the page resizes
  Then the sheet stays open

Scenario: Rows never stay on Starting
  Given a job that prints no stage line is running
  When I open Agent activity
  Then its row names the job's kind and its agent instead of "Starting"
```
