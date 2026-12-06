# PL-141: History still shows raw names for many entries

Bug
Category: UI/UX
Parent: PL-088
Serves: Better tools
Changes: Feature page/history panel

## Current behavior

After PL-088, history (`logWords`, `src/web/js/bar/words.js`) still shows raw op names for: change-concept, change-discovery, defer-fact, full-path, profile-correction-applied, kit-trial-start, kit-trial-end, the engineering-ref ops (flag-engineering-question, assign-engineering-ref, resolve-engineering-ref, engineering-build-stop, resolve-engineering-stop) and the capability ops (add-ask-proposal, keep-ask-proposal, describe-outcome, answer-target-support, set-surface-content). Runs show stage ids ("Ran ground", "A run failed at deeper"). Some lines print "undefined" when an arg is missing (outside-update, ask-target). The op-scan test in `test/web/log-words.test.js` (~74) misses ops written through spreads or helpers, and its gap list includes ops that may not reach the feature log (link, migrate, measureLayout). Found by the PL-088 run and review, 2026-12-05.

## Desired behavior

Every entry the history panel shows, including every run's stage, reads in plain words, no line prints undefined, and the test catches any op written to the feature log without wording.

## Definition of done

```gherkin
Scenario: Every op is worded
  Given any op written to a feature's log
  When the user opens history
  Then its line reads in plain words, with no op name, stage id or undefined
```
