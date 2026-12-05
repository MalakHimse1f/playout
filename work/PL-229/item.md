# PL-229: Agent activity loose ends: phone builds can't stop, the sheet closes on resize, and some rows stay on Starting

Bug

## Current behavior

Found in the PL-216 review (2026-12-05):

- Phone-started backlog builds show in Agent activity but have no Stop, because their stop route needs the access key even for the owner.
- The panel closes on any window resize, so a phone's address bar showing or hiding can close the sheet.
- The server builds each activity row separately for every open page.
- The dot also lights for jobs that ended while you were watching them on their own page.
- A job that emits no stage-start or status line shows "Starting" for its whole run.
- Backlog rows and timeline bars in flight still shimmer next to the shared spinner, and Ask's "Sending" uses the old three-dot pulse.

## Desired behavior

The owner can stop every job the panel lists, the sheet stays open while the page resizes, rows are built once per audience (owner, visitor), the dot only marks endings you did not see, every row names what the agent is doing, and in-flight work uses only the shared spinner.

## Definition of done

```gherkin
Scenario: Stop a phone build
  Given I own the project and a backlog build started from the phone is running
  When I select Stop on its row in Agent activity
  Then the build stops and the row shows it as stopped

Scenario: Sheet survives the address bar
  Given the Agent activity sheet is open on a phone
  When the browser's address bar hides and the page resizes
  Then the sheet stays open

Scenario: No dot for work I watched
  Given I am on a concept's page while its job ends
  When I look at the top bar
  Then the activity button shows no dot

Scenario: Rows never stay on Starting
  Given a job that prints no stage line is running
  When I open Agent activity
  Then its row names the job's kind and its agent instead of "Starting"

Scenario: One working sign
  Given a backlog row is building and an Ask request is sending
  When I look at both
  Then each shows the shared spinner and nothing shimmers or pulses
```
