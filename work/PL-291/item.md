# PL-291: One unreadable linked item file hides every waiting mark for its folder

Bug
Category: Moderate bugs
Parent: PL-162
Serves: Better tools
Changes: Project page/feature list

## Current behavior

Found by the PL-162 review (2026-12-05). `linkedBacklogs` in `src/server/repository.js` reads the D-NN files of the items features link. One unreadable file in a linked item drops the waiting mark of every feature linked to that folder, without saying so. It also reads the project settings a second time on each request although `projectDetail` already has them.

## Desired behavior

Each linked item is read on its own: an unreadable one affects only the features that link it, and the project settings are read once per request.

## Definition of done

```gherkin
Scenario: One broken D-NN file
  Given two features link Open D-NN questions in the same folder
  And one of those items has an unreadable file
  When I open the project page
  Then the other feature is still marked as waiting on me
```
