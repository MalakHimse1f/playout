# PL-077: Serving the habit-tracker sample says it is not a Playout project

Bug

## Current behavior

`playout serve` on a folder with `playout.json` at its root, but none in `.playout/`, says "is not a Playout project". The habit-tracker sample has that layout, so serving it directly fails. Found by the PL-020 runner, 2026-12-04.

## Desired behavior

Either serving reads a root `playout.json`, or the sample uses the layout serve expects. Either way, the sample can be served as shipped, and the error names the file it looked for.

## Definition of done

```gherkin
Scenario: Serve the shipped sample
  Given the habit-tracker sample folder as shipped
  When the user runs playout serve on it
  Then Playout opens the project

Scenario: Folder without a project
  Given a folder with no Playout project file
  When the user runs playout serve on it
  Then the error names where Playout looked for the project file
```
