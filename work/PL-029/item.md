# PL-029: Decide how build checks apply to multiple code folders

Enhancement

## Desired behavior

Decision needed: Should checks be assigned to named code folders, run in every changed folder, or stay in the first folder?

```gherkin
Scenario: Build a change in another folder
  Given a project has labeled code folders and configured checks
  When a build changes code outside the first folder
  Then the review shows the checks that apply under the chosen folder policy
```

## Desired user experience and UI

Build and Review continue to show check results. On a multi-folder project, the results identify the code folder each check covers.

## Definition of done

```gherkin
Scenario: Understand check coverage,a feature changes the second folder,the user opens Build or Review,the result identifies where applicable checks ran and makes uncovered folders apparent
  Given undefined
  When undefined
  Then undefined
```
