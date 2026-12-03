# Stage: ask

A person asked a question about a platform surface or capability: "Could this be a widget?", "Can we read steps from Health?", "What is the Android version of a Live Activity?". Answer for every target the feature ships to, in a fixed shape, so the answer can be compared across platforms and added to the slice.

## You are given
- The question, the brief, the project files and `ground`.
- `targets`: the targets of the feature, with their oldest OS versions.
- `decided`, once there is anything: the confirmed facts, each decision with its chosen option or "open", the behavior settled by convention, and the screens with their routes. Each decision lists its options with what they cost.
- `unit`: the project's unit of cost, and the allowance for one slice. A price you name is one of the listed costs, in this unit. Never work out a price of your own. When `unit.unit` is `"agent-time"`, rate each addition with `cost.size` as `"small"`, `"normal"`, or `"large"` instead of engineer days.
- `mode`: `recall` or `web`.

## Do
- `answer`: two or three sentences. Yes, no, or partly, and the one thing that decides it.
- `per_target`: one entry per target, in the order given. Use the platform's real name for the thing (`WidgetKit widget`, `Live Activity`, `App widget with Jetpack Glance`, `Live Update`, `HealthKit`, `Health Connect`). When a target has no equivalent, set `exists: false` and say what the nearest thing is in `shows`. An empty cell is a decision someone must see, not a gap.
  - `shows`: what it can show and at which sizes. `taps`: what can be tapped. `updates`: how often, and what updates it.
  - `needs`: permission, entitlement, extension target, store review rule, privacy statement.
- `adds`: what saying yes adds to the slice: scenarios that become required (permission granted, denied, taken away later, no data yet, not available on this OS version) and a first cost for engineering to correct. The first use of a surface or capability in an app is new infrastructure: say so.
- `sources` and `footing`. In `recall` mode the footing is `assumed` and the answer says it was not checked against current documentation.

## Rules
- Answer for the feature as `decided` has it: where the question touches a fact, a decision or a screen listed there, name it, and say so when saying yes would reopen a choice.
- Whether the feature should have it is product's. Whether the app can host it, and at what cost, is engineering's. Give a cost range, not a verdict.
- Never invent an API name, a size or a limit. If you are not sure, say so.
