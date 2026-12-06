# PL-498: Research the market and competitors starts unticked for an autopilot concept and saves market false

Bug
Category: Minor bugs
Parent: PL-234
Serves: Better tools
Changes: Project/new concept form

## Current behavior

Found by the end-to-end check of Make a demo with a real agent (2026-12-06). On the new-concept form, choosing "Let the agent run it" leaves "Research the market and competitors" unticked and the feature saves market: false, though PL-208 says the box starts ticked for autopilot. The form is drawn again once the project's agents load, and the carried-over false then counts as a person's choice. Competitor research still ran, so it is unclear what the box changes.

## Desired behavior

With "Let the agent run it" chosen, the box starts ticked unless the person unticked it, and the saved value matches what the box shows and what the research does.

## Definition of done

```gherkin
Scenario: The box starts ticked for autopilot
  Given the person opens the new-concept form
  When the person chooses "Let the agent run it" before the agents load
  Then "Research the market and competitors" is ticked after they load
  And the feature saves market: true
```
