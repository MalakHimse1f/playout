# PL-101: Read-only checks flag healthy item files

Bug

## Current behavior

The PL-059 checks mark healthy files read only: a markdown heading underlined with seven = signs, or conflict markers quoted in a code block, counts as Git conflict markers; an encoded image path (shots/my%20home.png) and images deeper than three folders, inside decisions/, or with extensions IMAGE doesn't list (.avif) are reported missing. Conflict markers are refused as conflict-markers on status change but conflict on answer. Found by the PL-059 run and review, 2026-12-05.

## Desired behavior

Only real conflicts (both <<<<<<< and >>>>>>> lines outside code blocks) and truly missing local images make a file read only, and both refusals use one reason.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the one reason is `conflict-markers`, already documented for status changes, so answers now use it too (for BACKLOG.md and item.md markers; an invalid decision file stays `conflict`). An image counts as present when its percent-decoded path is a file inside the item folder on disk, at any depth and with any extension; a path that leaves the folder (`../`) still counts as missing. A conflict whose hunk leaves a code fence open could hide its `>>>>>>>` line inside that fence and be missed; this follows the rule above as written.

## Definition of done

```gherkin
Scenario: Healthy files stay writable
  Given an item.md with a setext heading underlined by seven = signs
  And a current.html whose image path is percent-encoded and exists on disk
  When a person moves the item to In progress
  Then the move is accepted
```
