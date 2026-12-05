# PL-156: Image path checks disagree between the server and the repo checker

Bug
Category: Minor bugs
Parent: PL-101
Serves: Better tools
Changes: flow image path checks

## Current behavior

After PL-101 the server decodes encoded image paths and accepts images anywhere inside an item folder, but `work/check.mjs` (the repo's own checker) doesn't decode them and only accepts images at the top of the folder, so it is stricter. Image paths with HTML entities in current.html (e.g. `a&amp;b.png`) aren't decoded and are reported missing. An answer refused for a decision file with conflict markers still says `conflict` rather than `conflict-markers`. Found by the PL-101 run and review, 2026-12-05.

## Desired behavior

The server and work/check.mjs apply the same image rules, HTML entities are decoded, and every conflict-marker refusal uses one reason.

## Definition of done

```gherkin
Scenario: Image in a subfolder with an encoded name
  Given current.html shows shots/deep/my%20home.png and the file exists
  When work/check.mjs and the server check the item
  Then both accept it
```
