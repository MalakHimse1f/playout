# PL-240: An ask counts as answered by an exception granted for another slice

Bug
Category: Moderate bugs
Parent: PL-133
Serves: Better tools
Changes: Backlog/slice allowance

## Current behavior

Found by the PL-133 runner (2026-12-05). In src/core/history.js, pendingException treats any later exception as the answer to an allowance ask, without checking which slice it was granted for, so an exception for slice 1 can close slice 2's ask.

## Desired behavior

An ask is answered only by an exception granted for the same slice.

## Definition of done

```gherkin
Scenario: Another slice's exception does not answer an ask
  Given slice 2 asked for an allowance exception
  And an exception was granted for slice 1 afterwards
  When the backlog shows slice 2
  Then slice 2's ask is still waiting
```
