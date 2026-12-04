# PL-026: Compare alternative arrangements in Layout

Enhancement

## Desired behavior

```gherkin
Scenario: Compare screen arrangements
  Given a screen has a current drawing
  When the user asks for a few arrangements
  Then they can compare the resulting versions with the current drawing
```

## Desired user experience and UI

The current drawing and alternatives are labeled. The versions stay in Layout so the user can compare the same screen and pose.

## Definition of done

```gherkin
Scenario: See alternatives
  Given multiple arrangements were returned for a screen
  When the user reviews them
  Then each one is distinguishable and shows the same screen and pose for comparison
```
