# PL-223: Readiness profiles for roles, accessibility, performance, privacy and success measurement

Enhancement
Category: New features
Serves: Better tools
Changes: Settings/Playbook readiness profile

## Desired behavior

Lane, 2026-12-05: "takes a PM from concept to Engineer ready. If it doesn't do that yet, we have to get it up to that standard"

The audit (docs/research/engineer-ready-audit.md) found that roles and non-functional needs depend on team memory, and that success metrics stop before instrumentation. Product roles, performance, security, retention and analytics have no default check.

The Playbook ships four readiness profiles: Local UI change, Product permissions, API or data change, and New product. A team picks a default and can change it per feature. Each profile turns on the ready check lines it needs:

- Access: who can do each action, and what a denied or revoked person sees.
- Accessibility: screen reader text, focus order and contrast for the slice.
- Performance: a budget, such as "Streak opens in under 1 second on the target phone".
- Privacy and data: what is stored or sent, for how long, and what is never collected.
- Reliability: what happens when a save or a network call fails, and how the person recovers.
- Measurement: either instrumented, with event names, when each fires, properties, destination and a check engineers can run, or "Not measured" with a reason.

Each commitment has an owner and a verification line that lands in the work order. "Not measured" is allowed. It stays visible in the handoff, and Playout collects nothing by default.

```gherkin
Scenario: Product permissions profile asks for access rules
  Given the feature uses the Product permissions profile
  And no access rule says what a viewer sees on Edit
  When the ready check runs
  Then the Access line fails and names Edit
```

## Desired user experience and UI

Settings, Playbook gets a "Readiness profile" picker with the four profiles. Each shows the lines it adds, with a toggle per line for teams that want a custom mix. A feature's Decide header shows its profile with a Change link. Each new ready check line opens a small form with the fields above, an owner and a verification line. Measurement has a choice between "Instrumented" and "Not measured", and the second asks for a reason. See wireframe.html.

## Definition of done

```gherkin
Scenario: Local UI change stays light
  Given the feature uses the Local UI change profile
  When the ready check runs
  Then it shows Accessibility and Measurement but not Access or Performance

Scenario: Not measured is visible
  Given Measurement is set to Not measured with the reason "Local only, no analytics"
  When I export the handoff
  Then the handoff says "Not measured: Local only, no analytics"

Scenario: Instrumented needs a check
  Given Measurement is set to Instrumented with event "streak_checked_in"
  And no verification line is given
  When the ready check runs
  Then the Measurement line fails and asks for a check engineers can run

Scenario: Commitments reach the order
  Given a performance budget with owner Sam and a verification line
  When the work orders are written
  Then the order for the Streak screen lists the budget, owner and verification line

Scenario: Per-feature change
  Given the team default is Local UI change
  When I change one feature to API or data change
  Then only that feature's ready check gains the extra lines
```
