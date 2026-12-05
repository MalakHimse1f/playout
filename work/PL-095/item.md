# PL-095: A partial multi-repository merge says nothing was merged

Bug

## Current behavior

When a merge across several repositories fails partway, the earlier parts are already merged, but the error says only "Nothing was merged there". Found by the PL-047 run and review, 2026-12-05.

## Desired behavior

The message names which repositories merged and which did not.

## Definition of done

```gherkin
Scenario: Partial merge is reported truthfully
  Given a feature spans two repositories
  When the second merge fails after the first succeeded
  Then the message says the first merged and the second did not
```
