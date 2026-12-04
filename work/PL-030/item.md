# PL-030: Decide where multi-folder profile exports belong

Enhancement

## Desired behavior

Decision needed: Should the interface profile go to every code folder, selected folders, or only the first folder?

```gherkin
Scenario: Export the shared profile
  Given a project has more than one labeled code folder
  When the owner exports the interface profile into the code
  Then Playout uses the agreed folder policy and reports the destinations
```

## Desired user experience and UI

The export makes its destinations clear. The owner can see where each copy was written.

## Definition of done

```gherkin
Scenario: Confirm export destinations,a project has two code folders,the owner exports the interface profile,the reported destinations match the files written under the chosen policy
  Given undefined
  When undefined
  Then undefined
```
