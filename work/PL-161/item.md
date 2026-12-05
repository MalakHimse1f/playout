# PL-161: Whole-section record conflicts still use code wording

Bug
Category: UI/UX
Parent: PL-104
Serves: Better tools
Changes: Feature page/record conflicts

## Current behavior

Since PL-104 a broken decision answer is named in plain words, but other conflicts from `recordShapeProblem` (`src/core/record.js` ~1505-1508) still read `it is not an object`, `"id" is not text`, `"stage" is not a map by id`, `"brief" is not an object`, `"comments" is not a list`, and every message opens with the file path `features/<f>/record.json cannot be used:` (`src/server/store.js` ~654). An `own` answer that is not an object says "has no words". `playout serve <dir> <feature>` exits at startup when that feature's record is broken instead of starting and showing the conflict. Found by the PL-104 run and review, 2026-12-05.

## Desired behavior

Every record conflict a person sees names the part of the feature and the problem in plain words, and serve starts and shows it.

## Definition of done

```gherkin
Scenario: Broken section
  Given a record whose comments section is not a list
  When the person opens the feature
  Then the conflict says in plain words that the feature's comments can't be read
```
