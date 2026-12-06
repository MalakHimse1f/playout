# PL-284: Reports on an order's capability, profile or policy lines may match no line

Bug
Category: Moderate bugs
Parent: PL-138
Serves: Better tools
Changes: flow report matching

## Current behavior

Found by the PL-138 run (2026-12-05). Since PL-138 report matching renders the order to list its lines, but without the project's own settings. Lines that depend on live settings (capability, profile and policy sections, scenario drawing poses) are matched only by how close the wording is, so a report about one of them may match no line.

## Desired behavior

Matching renders the order with the same settings the agent's order file was written with, so every printed line can be matched exactly.

## Definition of done

```gherkin
Scenario: A report about a capability line
  Given an order file lists a capability line from the project's settings
  When an outside agent reports that line as wrong
  Then the report is matched to that line
```
