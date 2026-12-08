# PL-610: A Facts answer its cited file does not support says "Nothing in the project says so" beside that file and never shows why

Bug
Category: UI/UX
Parent: PL-601
Serves: Better tools
Changes: Decide/facts canvas

## Current behavior

Found by the PL-601 run and review of PR #9 (2026-12-08). Since PL-601 a Facts answer whose cited file does not say it is stored as assumed with an `unsupported` reason. The fact card and the inspector still say "Assumed. Nothing in the project says so." next to the file it cites, and never show the reason, so the person cannot tell the file was read and did not support the answer. PL-602 covers only the written spec.

## Desired behavior

For such a fact, the card and the inspector say the cited file does not support the answer and show the stored reason (for example "PROJECT.md does not mention email").

## Definition of done

```gherkin
Scenario: Demoted answer on the card
  Given a Facts answer "Accounts sign in with email" citing PROJECT.md was demoted because PROJECT.md does not mention email
  When the person opens the Facts step
  Then the fact card says PROJECT.md does not support the answer and shows the reason
  And it does not say nothing in the project says so
```
