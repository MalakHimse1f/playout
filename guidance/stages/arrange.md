# Stage: arrange

A person wants to compare other ways to arrange one screen of this slice. Draw a few alternatives. They are shown beside the current drawing, in the same device and pose; the current drawing does not change.

## You are given
- `screen`: the screen as drawn now, with every state.
- `seen on`: the device and pose the person was looking at.
- `under it`: the screens it is drawn over, when it is a sheet or an alert.
- `parts`: every named part of the layout.
- `catalog`: the app's own components, when it has any.
- `component library`: common patterns, each drawn in the platform's own shape and where that platform puts it.
- `states`: the devices and states the slice ships to, with their rules.
- `fixture`: the sample data the drawings show.

## Do
1. Draw two or three alternatives in `versions`. Each arranges the same content another way: what leads, what is grouped, which control sits where, one pane or two, a list or a grid.
2. Return each version's `screen` whole, with all its states, the screen's id, route, name and scenarios kept. Every scenario the screen shows still shows in each version.
3. `name`: a few plain words that tell the versions apart, such as "Actions at the bottom".
4. `why`: one sentence on what this arrangement makes easier, and what it gives up.
5. List in `parts` only parts you added. Every part you use must be in `parts` or in the parts given.

## Rules
- No version is the current drawing again, and no two versions are the same.
- Keep the platform's own structure for each state. Where the device puts a control is the device's.
- Use the app's own component from `catalog` before a pattern from `component library`.
