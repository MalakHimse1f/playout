# PL-178: Some missing-project errors give no next step

Bug
Category: Moderate bugs
Parent: PL-124
Serves: Better tools
Changes: Home/project list

## Current behavior

Since PL-124 the missing-project error no longer carries the `playout init` hint itself; the command line and the project page add their own, but the home-page project row (`src/server/http.js` ~173), the Backlog page's problem list (`src/server/backlogs.js` ~48), the agents' profile server (`src/server/profile-mcp.js` ~42) and other routes that call `readProject` directly show "is not a Playout project" with no next step. Moving a version 1 project writes an extra settings-log entry ("observed", by Unknown) that records the allowance with a `unit` field added, as if the settings had changed, with a later timestamp than the migrate entry but first in the file. Found by the PL-124 run and review, 2026-12-05.

## Desired behavior

Every place that reports a missing project says what to do next for that surface, and the version 2 move writes only the entries it needs, in time order.

## Definition of done

```gherkin
Scenario: Home page row for a missing project
  Given a registered folder that is no longer a Playout project
  When the person opens the home page
  Then its row says how to add the folder again
```
