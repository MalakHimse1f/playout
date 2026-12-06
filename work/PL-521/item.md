# PL-521: While a build runs on an agent other than the routing default, the side pane's "What a build uses" still names the default

Bug
Category: UI/UX
Parent: PL-239
Serves: Better tools
Changes: Backlog/side pane

## Current behavior

Found by the PL-239 run and review (2026-12-06). While a build runs on an agent other than the routing default (a crew lead or builder on another agent), the backlog side pane's "What a build uses, Agent" still shows the routing default (for example Claude Code, sonnet, medium), beside an Agent activity row naming the agent actually at work.

## Desired behavior

While a build runs, the side pane does not contradict Agent activity: it names the agent the build started, or makes clear that the routing default is only what a new build would use.

## Definition of done

```gherkin
Scenario: The side pane agrees with the agent a build started
  Given the routing default is Claude Code sonnet medium
  And a build is running on Claude Code opus high
  When the backlog side pane is open
  Then it does not name sonnet medium as the agent the running build uses
```
