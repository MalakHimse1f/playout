# PL-025: Show what each Decide option reuses or changes

Enhancement

## Desired behavior

```gherkin
Scenario: Read an option against the code
  Given repository evidence is available for the feature
  When the user compares options in Decide
  Then each option says what exists today and what choosing it would change
```

## Desired user experience and UI

An option’s details put current behavior beside the proposed change. The supporting source or evidence gap is visible with the claim.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the decisions stage writes three optional fields per option: `today` (what exists today, or what is unknown), `today_ref` (the file it was read from) and `change` (what choosing it changes). Option details show them as "Exists today" beside "Would change". Without `today_ref` the column says "No source in the code. Engineering confirms what exists today." The fields are optional so records decided before this keep working; their options show no such section until Decide runs again.

## Definition of done

```gherkin
Scenario: Understand the evidence
  Given one option has supporting code evidence and another lacks it
  When the user opens their details
  Then the first points to its evidence and the second states what is unknown
```
