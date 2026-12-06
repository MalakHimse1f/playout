# PL-466: Make a demo spends two agent calls and then fails when a drawn screen sets the page size

Bug
Category: Moderate bugs
Parent: PL-210
Serves: Better tools
Changes: flow Make a demo

## Current behavior

Found by the PL-210 run and review (2026-12-06). When a drawn screen sets the page size, Make a demo asks its agent, sends the reply back with "the prototype sets the page size", asks again and then fails. Its agent writes only taps and cannot fix a screen, so both calls are spent for nothing.

## Desired behavior

Make a demo refuses before asking its agent and names the screen to change. Or a change fixes the screen first and the demo is built after it.

## Definition of done

```gherkin
Scenario: Screen sets the page size before Make a demo
  Given a concept whose drawn screen ledger sets body height to 2000px
  When the owner chooses Make a demo
  Then no agent is asked
  And the refusal says to change the ledger screen
```
