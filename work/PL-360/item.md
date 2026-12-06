# PL-360: After adding the Custom answers line Decide says the file was changed since Playout wrote it

Bug
Category: Moderate bugs
Parent: PL-168
Serves: Better tools
Changes: Decide/linked questions

## Current behavior

Found by the PL-168 run and review (2026-12-06). When the person follows Decide's advice and adds a Custom answers line to a question file, Decide then says the file "could not be updated... it was changed since Playout wrote it", which is false.

## Desired behavior

Once the file can hold the answer, Decide says the next save writes it, or Playout writes it at once.

## Definition of done

```gherkin
Scenario: The person adds the Custom answers line
  Given Decide said D-01 stays Open because it has no Custom answers line
  When the person adds the line to D-01
  Then Decide no longer says the file was changed since Playout wrote it
```
