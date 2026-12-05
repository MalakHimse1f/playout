# PL-101: Read-only checks flag healthy item files

Bug

## Current behavior

The PL-059 checks mark healthy files read only: a markdown heading underlined with seven = signs, or conflict markers quoted in a code block, counts as Git conflict markers; an encoded image path (shots/my%20home.png) and images deeper than three folders, inside decisions/, or with extensions IMAGE doesn't list (.avif) are reported missing. Conflict markers are refused as conflict-markers on status change but conflict on answer. Found by the PL-059 run and review, 2026-12-05.

## Desired behavior

Only real conflicts (both <<<<<<< and >>>>>>> lines outside code blocks) and truly missing local images make a file read only, and both refusals use one reason.

## Definition of done

```gherkin
Scenario: Healthy files stay writable
  Given an item.md with a setext heading underlined by seven = signs
  And a current.html whose image path is percent-encoded and exists on disk
  When a person moves the item to In progress
  Then the move is accepted
```
