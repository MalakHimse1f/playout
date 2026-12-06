# PL-289: Adopting a folder with an older Playout .gitignore does not offer the update

Bug
Category: Minor bugs
Parent: PL-143
Serves: Better tools
Changes: flow adopt

## Current behavior

Found by the PL-143 run (2026-12-05). Adopting a folder whose project already has an older Playout `.playout/.gitignore` does not offer the updated rules in the adopt flow; the offer appears only on the project page afterwards.

## Desired behavior

The adopt flow shows the same offer when the folder's .gitignore is an older Playout text.

## Definition of done

```gherkin
Scenario: Adopt a folder from before PL-085
  Given a folder whose .playout/.gitignore was written before PL-085
  When the owner adopts it
  Then the adopt flow offers the updated ignore rules
```
