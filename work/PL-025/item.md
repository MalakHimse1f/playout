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

## Definition of done

```gherkin
Scenario: Understand the evidence,one option has supporting code evidence and another lacks it,the user opens their details,the first points to its evidence and the second states what is unknown
  Given undefined
  When undefined
  Then undefined
```
