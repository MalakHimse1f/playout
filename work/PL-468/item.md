# PL-468: A drawn screen whose script never ends holds each page-size check for about 50 seconds and hides the other screens' results

Bug
Category: Moderate bugs
Parent: PL-210
Serves: Better tools
Changes: flow concept checks

## Current behavior

Found by the PL-210 run and review (2026-12-06). A drawn screen whose script never ends (onerror="while(1){}") holds each page-size render check for about 50 s (a 25 s limit, tried twice) and then passes. One browser renders every such screen, so the other screens' results are lost too. An ask can wait up to about 150 s.

## Desired behavior

A screen whose script does not finish is reported on its own within a few seconds, as a screen that does not finish rendering, and the other screens are still checked.

## Definition of done

```gherkin
Scenario: Script never ends
  Given a reply with a screen whose img has onerror="while(1){}" and a screen whose script sets body height to 2000px
  When Playout checks the reply
  Then the check ends within 10 seconds
  And the reply is sent back naming both screens
```
