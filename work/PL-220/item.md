# PL-220: Every action and state in a slice traces to an acceptance example

Enhancement
Category: Enhancements
Serves: Better tools
Changes: Spec/ready check

## Desired behavior

Lane, 2026-12-05: "takes a PM from concept to Engineer ready. If it doesn't do that yet, we have to get it up to that standard"

The audit (docs/research/engineer-ready-audit.md) ranks missing acceptance for product behavior and states as the first readiness gap. In the live run, check-in, undo and navigation were left to conventions. The concept backlog for Daily Streak had no reload, date rollover or failed save scenario.

Playout traces each interactive part and each required state to at least one acceptance example. It uses the existing scenario, screen and part IDs. A control or state with no example is listed as untraced. A person can mark a state N/A for the slice with a short reason. Loading, empty, failure, recovery and each device pose need an example or an N/A.

The same trace runs on concept backlog proposals before they are written. A behavior the concept spec promises, such as "check-ins are saved on this device", must appear as acceptance in at least one backlog item. Make it work stays a happy-path demo (PL-208). The flag asks the backlog to carry the promise as acceptance. It does not ask the demo to persist data. The confirm preview says plainly when the demo does not do what the spec promises.

```gherkin
Scenario: An untraced control holds the slice
  Given a screen has an Undo button
  And no scenario covers what Undo does
  When the ready check runs
  Then the line "Every action and state has an example" fails and names Undo
```

## Desired user experience and UI

The ready check gets one line: "Every action and state has an example". When it fails, it lists each untraced part or state with a link to the screen, and an "N/A for this slice" choice that asks for a reason. Passing text gives the counts, for example "9 actions, 5 states, 2 N/A".

The concept backlog confirm preview gets a "Promised in the spec" box. Each promise shows the item that carries it, or "No item carries this yet" with a button to add a scenario. A note says when the demo does not do it ("The demo keeps check-ins in memory"). See wireframe.html.

## Definition of done

```gherkin
Scenario: Every action covered
  Given every interactive part and required state has a scenario
  When the ready check runs
  Then the trace line passes with the counts

Scenario: N/A needs a reason
  Given the loading state has no example
  When I mark it N/A for this slice with the reason "Reads a local value"
  Then the trace line passes
  And the handoff lists loading as N/A with that reason

Scenario: Concept promise with no acceptance
  Given the concept spec says check-ins are saved on this device
  And no proposed item has a reload or failed save scenario
  When I open the backlog confirm preview
  Then "Promised in the spec" shows "No item carries this yet" for saving

Scenario: Demo gap is named, not fixed
  Given the Make it work demo keeps check-ins in memory
  When I open the backlog confirm preview
  Then it says the demo does not save check-ins
  And the demo is unchanged

Scenario: Adding the missing scenario clears the flag
  Given saving has no item
  When I add a reload scenario to the "Check in" item
  Then the saving promise shows the "Check in" item
```
