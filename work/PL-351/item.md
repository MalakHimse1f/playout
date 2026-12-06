# PL-351: A refresh that adds the same short word elsewhere makes a removed field's words count as sent

Bug
Category: Moderate bugs
Parent: PL-163
Serves: Better tools
Changes: flow typed words on refresh

## Current behavior

Found by the PL-163 run and review (2026-12-06). A removed field's words count as already on the page when the refresh shows them more often as whole words. An unrelated refresh that adds the same short word (another viewer's "Yes", a "Done" label) makes the person's unsent words count as sent, and they disappear without a toast.

## Desired behavior

Words count as sent only when the person's own save of that field succeeded; otherwise they go to the kept-words toast.

## Definition of done

```gherkin
Scenario: Someone else's Yes
  Given the person typed Yes in a field that a refresh removes
  And the same refresh adds another Yes elsewhere on the page
  When the refresh happens
  Then the person's Yes is in the kept-words toast
```
