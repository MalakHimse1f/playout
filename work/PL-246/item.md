# PL-246: Outcomes wording about exceptions is out of date

Bug
Category: Minor bugs
Parent: PL-133
Serves: Better tools
Changes: Outcomes/slice bars

## Current behavior

Found by the PL-133 review (2026-12-05). The chart caption still says a striped bar went over "with a logged exception", though bars now count only an exception granted for their own slice. When a slice's exception covers less than its overage, its size reads "over, no exception" but its tooltip still lists that exception without saying it does not cover the overage.

## Desired behavior

The caption says "with an exception granted for its slice". A tooltip that lists an exception too small for the overage says it does not cover it.

## Definition of done

```gherkin
Scenario: An exception too small for the overage
  Given slice 2 is over by 1.5 days and has an exception for 1 day
  When I hover its bar on Outcomes
  Then the tooltip lists the exception and says it does not cover the overage
```
