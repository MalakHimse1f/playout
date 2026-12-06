# PL-298: A record that is not valid JSON is left out of the project-wide D-NN links

Bug
Category: Moderate bugs
Parent: PL-166
Serves: Better tools
Changes: flow backlog links

## Current behavior

Found by the PL-166 review (2026-12-05). `projectDecisionLinks` skips a feature record that is not valid JSON (for example one with Git conflict markers), so the other feature's copy of a D-NN link passes as if it were the only one.

## Desired behavior

A record that cannot be parsed is reported, and the D-NN links it might hold are treated as unknown, so no decision counts as answered by a D-NN that record could also link.

## Definition of done

```gherkin
Scenario: A record with conflict markers
  Given feature B's record has Git conflict markers and links D-01
  And feature A links the same answered D-01
  When A's Spec gate is checked
  Then the decision is not answered
  And A says another feature's record could not be read
```
