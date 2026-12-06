# PL-441: The desktop Backlog pane works out its own Ready to hand off and ignores acceptance

Bug
Category: Moderate bugs
Parent: PL-219
Serves: Better tools
Changes: Backlog/work order pane

## Current behavior

Found by the PL-219 run and review (2026-12-06). Since PL-219 `backlog.json` says `acceptance not set` instead of `ready to hand off` while acceptance is unset, but the desktop Backlog pane works out its own status in `src/web/js/backlog/model.js` and ignores that rule.

## Desired behavior

The pane shows the same status backlog.json gives.

## Definition of done

```gherkin
Scenario: Acceptance unset
  Given the ready check passed and the playbook leaves acceptance unset
  When I open the work order in the Backlog
  Then it does not say Ready to hand off
```
