# PL-318: A review started by an outside agent's done is not started again after trusting

Bug
Category: Moderate bugs
Parent: PL-148
Serves: Better tools
Changes: flow review

## Current behavior

Found by the PL-148 review (2026-12-06). When an outside agent reports done while the project's commands are untrusted, the automatic review is refused, and nothing starts it again after the owner trusts the commands.

## Desired behavior

After the owner trusts the commands, a review that was refused for trust starts, or the Backlog offers to start it.

## Definition of done

```gherkin
Scenario: Trust after an outside done
  Given an outside agent reported done while the commands were untrusted
  When the owner trusts the commands
  Then the review starts or is offered
```
