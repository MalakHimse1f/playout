# PL-297: Linking or unlinking a D-NN in one feature leaves the other feature's open pages stale

Bug
Category: Moderate bugs
Parent: PL-166
Serves: Better tools
Changes: Decide/linked questions

## Current behavior

Found by the PL-166 review (2026-12-05). When another feature links or unlinks the same D-NN, open pages of the first feature do not refresh. Its Decide page and "every decision made" screen stay stale until a reload, though the Spec gate reads fresh.

## Desired behavior

A link or unlink in one feature refreshes every open page that shows that D-NN.

## Definition of done

```gherkin
Scenario: Another feature unlinks
  Given features A and B link the same D-NN and A's Decide page is open
  When B unlinks it
  Then A's Decide page shows the question answered without a reload
```
