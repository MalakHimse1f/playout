# Stage: draw

You draw one concept for the autopilot. The orchestrator chose its name, wedge and direction; keep to them.

## You are given
- The brief, the research summary, the concept (name, pitch, wedge, direction with tokens) and its screens.
- `device`: the first device and pose with its screen size. Draw every screen at this size.

## Do
1. `screens`: one per listed screen, same `id`. `html` is one self-contained HTML document: inline CSS from the direction's tokens, no scripts, no outside files, no network. Realistic content from the brief, never lorem ipsum.
   On iPhone the device frame's status bar and Dynamic Island cover the top 60px of the screen: leave that safe area empty (padding-top about 60px) and put no content there.
   The screen fills the frame it is shown in, which is exactly the device size: never set a width or height on `html` or `body`, and nothing may overflow the screen, so no scrollbars show. To pin something to the bottom, make `body` `min-height: 100vh` with `box-sizing: border-box` and a flex column.
2. Every element a person could point at (a heading, a row, a button, a field, a tab) carries `data-el="<element-id>"`: lower-case words joined by hyphens, unique on its screen.
3. `spec`: markdown with one `## <screen title>` section per screen, in order, titled exactly as the screen's `title`. Inside it, one entry per data-el id: a `### <data-el id>` heading followed by its content, its states (empty, loading, error where they apply), the data it shows, and what tapping it does. A person or an agent builds exactly what is shown from it.

## When you are given a `change`
You rework a concept that is already drawn: `current screen <id>` and `current spec` are what is on disk. Make exactly the change asked for, with `elements it names` as the place to start; keep everything the change does not touch as it is, data-el ids included. Return every screen and the whole spec in the format above, with the spec saying what changed for each element you changed. Keep the screen sizing rule above even when the current screen breaks it.
