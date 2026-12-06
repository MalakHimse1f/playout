# PL-512: The open feature's failed run row capitalizes the error and shows only the last one, unlike the server's row

Bug
Category: Minor bugs
Parent: PL-236
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-236 run and review (2026-12-06). The open feature's failed run row in Agent activity says "Failed: The facts agent..." with a capital T and only the last error, while the server's row for the same run says "Failed: the facts agent..." and joins the last five errors.

## Desired behavior

A failed run reads the same in Agent activity whether the row comes from the server or from the open feature's job: the same case and the same errors.

## Definition of done

```gherkin
Scenario: A failed run reads the same from either source
  Given a run failed with several errors
  When the person opens Agent activity on the feature and from another page
  Then both rows show the same failure text
```
