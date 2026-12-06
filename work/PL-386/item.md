# PL-386: Linking a chosen decision to a file that can't hold its answer is allowed

Bug
Category: Moderate bugs
Parent: PL-172
Serves: Better tools
Changes: Decide/question link chooser

## Current behavior

Found by the PL-172 run and review (2026-12-06). Linking a chosen decision to a D-NN file with no letter for its chosen option leaves the file Open, marked as Playout's view, and unanswerable from the phone; the chooser neither warns nor refuses. Linking a chosen decision to a D-NN file that isn't UTF-8 rewrites it with replacement characters at link time.

## Desired behavior

The chooser says why such a file can't take the link and refuses it, as phone answers refuse a non-UTF-8 file.

## Definition of done

```gherkin
Scenario: No letter for the chosen option
  Given a chosen decision whose option has no letter in D-02
  When I try to link it to D-02
  Then the chooser says D-02 has no answer for that option and does not link it
```
